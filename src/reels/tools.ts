/**
 * Tools that make the AI parts of an idea on the creator's own Higgsfield account (plans/13).
 * Claude calls them when the creator wants the shots or images, and the card's Make buttons call
 * them too (visibility model + app):
 * - june_make {draftId, platform, confirm}: confirm=false asks Higgsfield for the credit cost only;
 *   confirm=true submits one clip per `ai` beat of a video plan (generate_video), or one image per
 *   `ai` slide of an image plan (generate_image), in that platform's frame (aspect ratio and
 *   resolution). Screen, film and graphic beats and screenshot slides are the creator's.
 * - june_make_status {draftId, platform}: checks those jobs and saves each finished one.
 * - june_make_reel / june_reel_status: card-only aliases for cards opened before june_make. An
 *   older Reel draft (`reel`, no plan) is made exactly as before: vertical 9:16, plain job ids in
 *   drafts.reel_job_id, progress in drafts.reel_status, the first clip in drafts.video_url. An idea
 *   with a plan goes through june_make for its Instagram frame (or X, if it isn't for Instagram).
 *
 * Job storage for june_make: drafts.reel_job_id holds the jobs in flight as
 * "platform:kind:index:jobId" entries (joinJobIds). A finished job becomes a MediaItem in
 * drafts.media and its entry is removed; a failed job's entry is removed too, so the next Make makes
 * only what is missing. Both are written in one transaction with the row locked, so X and Instagram
 * jobs on the same idea never overwrite each other. No new migration.
 *
 * The draft must belong to the creator. Without a Higgsfield connection the result says where to
 * connect it (the June dashboard) instead of failing. Never pays twice for one tap: a platform with
 * jobs in flight, or with everything made, starts nothing.
 */
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import {
  type ConnectedToolResult,
  NotConnectedError,
  callConnectedTool as realCallConnectedTool,
} from "@/connect";
import {
  Format,
  ImageFrame,
  ImagePlan,
  isImageFormat,
  isVideoFormat,
  MediaItem,
  type Platform,
  ReelPlan,
  VideoFrame,
  VideoPlan,
  VideoUrl,
} from "@/core/contracts";
import { drafts } from "@/db/schema";
import { frameFor } from "@/formats/catalog";
import { fail, ok, type ToolCtx, type ToolResult } from "@/mcp/ctx";
import { describeIssues } from "@/mcp/tools/issues";
import {
  beatClips,
  type ClipRequest,
  generateArgs,
  HIGGSFIELD,
  imageArgs,
  isUnknownTool,
  jobEntry,
  joinJobIds,
  parseJob,
  parseJobEntry,
  REEL_FRAME,
  reelClips,
  resultReason,
  shapeOf,
  slideImages,
  splitJobIds,
  videoFrame,
} from "./higgsfield";
import {
  MAKE_TOOL_NAMES,
  MakeInput,
  MakeJobOutput,
  MakeReelInput,
  MakeStatusInput,
  REEL_TOOL_NAMES,
  ReelJobOutput,
  ReelStatusInput,
} from "./schemas";

export {
  MAKE_TOOL_NAMES,
  MakeInput,
  MakeJobOutput,
  MakeReelInput,
  MakeStatusInput,
  REEL_TOOL_NAMES,
  ReelJobOutput,
  ReelStatusInput,
};

export interface ReelDeps {
  callConnectedTool(
    creatorId: string,
    provider: "higgsfield",
    tool: string,
    args: Record<string, unknown>,
  ): Promise<ConnectedToolResult>;
  log(message: string): void;
}

export const defaultReelDeps: ReelDeps = {
  callConnectedTool: (creatorId, provider, tool, args) =>
    realCallConnectedTool(creatorId, provider, tool, args),
  log: (m) => console.warn(`[june] ${m}`),
};

const NO_DRAFT =
  "No draft with that draftId for this creator. Use a draftId from the june_show result.";
const UNREACHABLE = "June couldn't reach Higgsfield just now. Try again in a minute.";
const MAKE_HINT =
  'Send draftId (a uuid from june_show), platform ("x" or "instagram": whose frame to make it in) and confirm (false for the cost, true to start).';
const STATUS_HINT = 'Send draftId (a uuid from june_show) and platform ("x" or "instagram").';
const REEL_IS_INSTAGRAM =
  'This older idea\'s Reel is for Instagram. Call june_make with platform "instagram".';

const PLATFORM_NAME: Record<Platform, string> = { x: "X", instagram: "Instagram" };

async function loadDraft(ctx: ToolCtx, draftId: string) {
  const [row] = await ctx.db
    .select({
      id: drafts.id,
      xText: drafts.xText,
      igCaption: drafts.igCaption,
      format: drafts.format,
      plan: drafts.plan,
      media: drafts.media,
      reel: drafts.reel,
      videoUrl: drafts.videoUrl,
      reelJobId: drafts.reelJobId,
      reelStatus: drafts.reelStatus,
    })
    .from(drafts)
    .where(and(eq(drafts.id, draftId), eq(drafts.creatorId, ctx.creatorId)))
    .limit(1);
  return row ?? null;
}
type DraftRow = NonNullable<Awaited<ReturnType<typeof loadDraft>>>;

const whereDraft = (ctx: ToolCtx, draftId: string) =>
  and(eq(drafts.id, draftId), eq(drafts.creatorId, ctx.creatorId));

/** An idea is for X when it has X text, and for Instagram when it has a caption or an older Reel. */
function isFor(row: DraftRow, platform: Platform): boolean {
  return platform === "x"
    ? row.xText.trim() !== ""
    : row.igCaption.trim() !== "" || row.reel !== null;
}

/** An older Reel draft: a Reel plan and no format plan. It is made as a 9:16 Reel. */
const isOlderReel = (row: DraftRow) => row.plan === null && ReelPlan.safeParse(row.reel).success;

function short(reason: string): string {
  const clean = reason.replace(/\s+/g, " ").trim();
  return clean.length > 200 ? `${clean.slice(0, 199)}…` : clean;
}

function connectResult<T extends { draftId: string; seconds: number | null }>(
  ctx: ToolCtx,
  base: T,
) {
  const url = ReelJobOutput.shape.url.safeParse(ctx.dashboardUrl()).data;
  return ok(
    {
      ...base,
      state: "needs_connect" as const,
      credits: null,
      needsConnect: "higgsfield" as const,
      ...(url ? { url } : {}),
    },
    `Higgsfield is not connected to June. Ask the creator to connect it in the June dashboard${url ? ` (${url})` : ""}, then try again.`,
  );
}

// ---------- What to make ----------

/** One clip or image June asks Higgsfield for. `index` is its beat or slide in the plan. */
interface MakeItem {
  index: number;
  /** Clip length in seconds; null for an image. */
  seconds: number | null;
  /** Arguments for the generate tool; getCost asks only for the credit cost. */
  args(getCost: boolean): Record<string, unknown>;
}

interface Target {
  kind: "video" | "image";
  /** generate_video or generate_image. */
  tool: string;
  /** A separate cost tool tried first (videos), else the generate tool with get_cost. */
  estimateTool: string | null;
  /** "16:9 · 720p", for messages. */
  frameLabel: string;
  /** What had to change for the model (e.g. 4:5 made as 3:4), said to the creator. */
  changes: string[];
  items: MakeItem[];
}

const StoredVideo = z.object({ video: VideoPlan });
const StoredImage = z.object({ image: ImagePlan });

function videoTarget(plan: VideoPlan, format: Format | null, platform: Platform): Target {
  const asked = VideoFrame.safeParse(
    frameFor(
      format && isVideoFormat(format) ? format : "ai_video",
      platform,
      plan.frames,
      undefined,
    ),
  ).data ?? { aspect: "9:16", resolution: "720p" };
  const { frame, changes } = videoFrame(asked);
  return {
    kind: "video",
    tool: HIGGSFIELD.generateTool,
    estimateTool: HIGGSFIELD.estimateTool,
    frameLabel: `${frame.aspect} · ${frame.resolution}`,
    changes,
    items: beatClips(plan, frame).map((clip) => ({
      index: clip.index,
      seconds: clip.seconds,
      args: (getCost) => generateArgs(clip, frame, getCost),
    })),
  };
}

function imageTarget(plan: ImagePlan, format: Format | null, platform: Platform): Target {
  const frame = ImageFrame.safeParse(
    frameFor(
      format && isImageFormat(format) ? format : "carousel",
      platform,
      plan.frames,
      undefined,
    ),
  ).data ?? { aspect: "4:5", resolution: "2k" };
  return {
    kind: "image",
    tool: HIGGSFIELD.imageTool,
    estimateTool: null,
    frameLabel: `${frame.aspect} · ${frame.resolution}`,
    changes: [],
    items: slideImages(plan).map((slide) => ({
      index: slide.index,
      seconds: null,
      args: (getCost) => imageArgs(slide.prompt, frame, getCost),
    })),
  };
}

/** The idea's plan as what to make on one platform, or a message saying how to fix the call. */
function planTarget(row: DraftRow, platform: Platform): Target | string {
  if (!isFor(row, platform)) {
    const other: Platform = platform === "x" ? "instagram" : "x";
    return isFor(row, other)
      ? `This idea isn't for ${PLATFORM_NAME[platform]}. Call june_make with platform "${other}".`
      : `This idea isn't for ${PLATFORM_NAME[platform]}.`;
  }
  if (row.plan === null) {
    return "This idea has no video or image plan, so there is nothing for Higgsfield to make. To make AI shots or images, show it again with june_show in a video or image format with its plan.";
  }
  const format = Format.safeParse(row.format).data ?? null;
  const video = StoredVideo.safeParse(row.plan).data?.video;
  const image = video ? undefined : StoredImage.safeParse(row.plan).data?.image;
  const target = video
    ? videoTarget(video, format, platform)
    : image
      ? imageTarget(image, format, platform)
      : null;
  if (!target)
    return "This idea's plan can't be read. Show it again with june_show, then try again.";
  if (!target.items.length) {
    return target.kind === "video"
      ? 'Nothing for Higgsfield to make: every beat in this plan is filmed or recorded by you (screen and film beats) or added in your edit (graphic cards). To have June make a shot, give a beat source "ai" with a prompt, then show the idea again with june_show.'
      : 'Nothing for Higgsfield to make: every slide in this plan is a screenshot or chart supplied by you. To have June make a slide, give it source "ai" with a prompt, then show the idea again with june_show.';
  }
  return target;
}

// ---------- Higgsfield calls ----------

function call(ctx: ToolCtx, deps: ReelDeps, tool: string, args: Record<string, unknown>) {
  return deps.callConnectedTool(ctx.creatorId, HIGGSFIELD.provider, tool, args);
}

/**
 * Credits for these items, or why Higgsfield refused. Videos ask the cost tool first and fall back
 * to the generate tool with get_cost once it turns out the server doesn't have it.
 */
async function estimateCost(
  ctx: ToolCtx,
  target: Pick<Target, "tool" | "estimateTool">,
  items: MakeItem[],
  deps: ReelDeps,
): Promise<{ credits: number | null } | { refused: string }> {
  let credits: number | null = 0;
  let estimateTool = target.estimateTool;
  for (const item of items) {
    let result: ConnectedToolResult | null = null;
    if (estimateTool) {
      result = await call(ctx, deps, estimateTool, item.args(false));
      deps.log(`higgsfield ${estimateTool} → ${shapeOf(result)}`);
      if (isUnknownTool(result)) {
        estimateTool = null;
        result = null;
      }
    }
    if (!result) {
      result = await call(ctx, deps, target.tool, item.args(true));
      deps.log(`higgsfield ${target.tool}(get_cost) → ${shapeOf(result)}`);
    }
    if (result.isError) return { refused: short(resultReason(result)) };
    const c = parseJob(result).credits;
    credits = credits === null || c === null ? null : credits + c;
  }
  return { credits };
}

async function checkJob(ctx: ToolCtx, jobId: string, deps: ReelDeps) {
  let last: ConnectedToolResult | null = null;
  for (const tool of HIGGSFIELD.statusTools) {
    const result = await call(ctx, deps, tool.name, tool.args(jobId));
    deps.log(`higgsfield ${tool.name} → ${shapeOf(result)}`);
    last = result;
    if (!isUnknownTool(result)) break;
  }
  const result = last ?? { content: [], isError: true };
  return { job: parseJob(result), result };
}

// ---------- june_make on a plan: entries in flight, media when done ----------

function readMedia(raw: unknown): MediaItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((m) => {
    const item = MediaItem.safeParse(m).data;
    return item ? [item] : [];
  });
}

const mediaKey = (m: Pick<MediaItem, "platform" | "kind" | "index">) =>
  `${m.platform}:${m.kind}:${m.index}`;

/** What was made for one platform and kind, in plan order. */
function madeFor(media: MediaItem[], platform: Platform, kind: Target["kind"]): MediaItem[] {
  return media
    .filter((m) => m.platform === platform && m.kind === kind)
    .sort((a, b) => a.index - b.index);
}

/** Entries in flight for one platform and kind (older Reel ids and other platforms left out). */
function inFlight(reelJobId: string | null, platform: Platform, kind: Target["kind"]) {
  return splitJobIds(reelJobId).flatMap((raw) => {
    const e = parseJobEntry(raw);
    return e && e.platform === platform && e.kind === kind ? [{ raw, ...e }] : [];
  });
}

/**
 * Adds and removes job entries and appends media, in one transaction with the row locked: a Make
 * for X and one for Instagram running at once each keep their own jobs. Media keeps the first item
 * for each platform, kind and index.
 */
async function saveJobs(
  ctx: ToolCtx,
  draftId: string,
  change: { add?: string[]; remove?: string[]; media?: MediaItem[] },
): Promise<MediaItem[]> {
  return ctx.db.transaction(async (tx) => {
    const where = whereDraft(ctx, draftId);
    const [cur] = await tx
      .select({ reelJobId: drafts.reelJobId, media: drafts.media })
      .from(drafts)
      .where(where)
      .for("update");
    const drop = new Set(change.remove ?? []);
    const entries = [
      ...splitJobIds(cur?.reelJobId ?? null).filter((e) => !drop.has(e)),
      ...(change.add ?? []),
    ];
    const media = readMedia(cur?.media);
    const seen = new Set(media.map(mediaKey));
    for (const m of change.media ?? []) {
      if (seen.has(mediaKey(m))) continue;
      seen.add(mediaKey(m));
      media.push(m);
    }
    await tx
      .update(drafts)
      .set({
        reelJobId: entries.length ? joinJobIds(entries) : null,
        media: media.length ? media : null,
        updatedAt: ctx.now(),
      })
      .where(where);
    return media;
  });
}

const noun = (kind: Target["kind"], n: number) =>
  kind === "video" ? (n === 1 ? "shot" : "shots") : n === 1 ? "image" : "images";

function output(
  draftId: string,
  platform: Platform,
  target: Target,
  items: MakeItem[],
  fields: Pick<MakeJobOutput, "state"> & Partial<MakeJobOutput>,
): MakeJobOutput {
  const video = target.kind === "video";
  return {
    draftId,
    platform,
    kind: target.kind,
    credits: null,
    seconds: video ? items.reduce((sum, i) => sum + (i.seconds ?? 0), 0) : null,
    clips: video ? items.length : null,
    images: video ? null : items.length,
    ...fields,
  };
}

async function makePlan(
  ctx: ToolCtx,
  row: DraftRow,
  platform: Platform,
  target: Target,
  confirm: boolean,
  deps: ReelDeps,
): Promise<ToolResult<MakeJobOutput>> {
  const draftId = row.id;
  const where = PLATFORM_NAME[platform];
  const made = madeFor(readMedia(row.media), platform, target.kind);
  const madeAt = new Set(made.map((m) => m.index));
  const missing = target.items.filter((i) => !madeAt.has(i.index));
  const changes = target.changes.length ? ` Note: ${target.changes.join("; ")}.` : "";

  if (inFlight(row.reelJobId, platform, target.kind).length) {
    return ok(
      output(draftId, platform, target, target.items, { state: "queued", media: made }),
      `These AI ${noun(target.kind, 2)} for ${where} are already being made. Check them with june_make_status.`,
    );
  }
  if (!missing.length) {
    return ok(
      output(draftId, platform, target, target.items, { state: "done", media: made }),
      `Already made: ${made.length} AI ${noun(target.kind, made.length)} for ${where}, saved on the idea.`,
    );
  }

  const what = `${missing.length} AI ${noun(target.kind, missing.length)} for ${where} (${target.frameLabel})`;
  try {
    if (!confirm) {
      const est = await estimateCost(ctx, target, missing, deps);
      if ("refused" in est) {
        return ok(
          output(draftId, platform, target, missing, {
            state: "failed",
            reason: est.refused,
            media: made,
          }),
          `Higgsfield refused ${what}.`,
        );
      }
      return ok(
        output(draftId, platform, target, missing, {
          state: "estimate",
          credits: est.credits,
          media: made,
        }),
        `${est.credits === null ? "Higgsfield didn't say the cost of" : `About ${est.credits} Higgsfield credits for`} ${what}.${changes} Ask the creator, and call june_make with confirm true only if they agree.`,
      );
    }

    // One generate call per item. An image may come back finished; the rest are polled.
    const add: string[] = [];
    const now: MediaItem[] = [];
    const started: MakeItem[] = [];
    let credits: number | null = 0;
    let stopped: string | null = null;
    for (const item of missing) {
      let result: ConnectedToolResult;
      try {
        result = await call(ctx, deps, target.tool, item.args(false));
      } catch (e) {
        if (!add.length && !now.length) throw e;
        stopped = "June lost Higgsfield partway: make again for the rest.";
        break; // keep (and save) the jobs that started: they are paid for
      }
      deps.log(`higgsfield ${target.tool} → ${shapeOf(result)}`);
      const job = parseJob(result);
      const url = VideoUrl.safeParse(job.resultUrl).data;
      const at = { platform, kind: target.kind, index: item.index };
      if (!result.isError && url && (job.status === "done" || (!job.status && !job.jobId))) {
        now.push({ ...at, url });
      } else if (!result.isError && job.jobId && job.status !== "failed") {
        add.push(jobEntry({ ...at, jobId: job.jobId }));
      } else {
        stopped = result.isError
          ? short(resultReason(result))
          : job.status === "failed"
            ? `Higgsfield refused it (${job.statusWord ?? "failed"}).`
            : "Higgsfield didn't return a job id.";
        break; // stop at the first refusal: the rest would likely fail the same way
      }
      started.push(item);
      credits = credits === null || job.credits === null ? null : credits + job.credits;
    }
    if (!add.length && !now.length) {
      return ok(
        output(draftId, platform, target, missing, {
          state: "failed",
          reason: stopped ?? "Higgsfield didn't start them.",
          media: made,
        }),
        `Higgsfield didn't start ${what}.`,
      );
    }
    const media = madeFor(await saveJobs(ctx, draftId, { add, media: now }), platform, target.kind);
    const reason = stopped ? { reason: short(`Not all started: ${stopped}`) } : {};
    if (!add.length) {
      return ok(
        output(draftId, platform, target, started, {
          state: "done",
          credits: credits || null,
          media,
          ...reason,
        }),
        `Made ${now.length} AI ${noun(target.kind, now.length)} for ${where}, saved on the idea.`,
      );
    }
    return ok(
      output(draftId, platform, target, started, {
        state: "queued",
        credits: credits || null,
        media,
        ...reason,
      }),
      `Making ${started.length} AI ${noun(target.kind, started.length)} for ${where} on Higgsfield (${target.kind === "video" ? "clips usually take 1–3 minutes" : "usually under a minute"}). Check them with june_make_status after a short wait; the June card also shows the progress.`,
    );
  } catch (e) {
    if (e instanceof NotConnectedError) {
      return connectResult(
        ctx,
        output(draftId, platform, target, missing, { state: "needs_connect", media: made }),
      );
    }
    deps.log(`higgsfield call threw: ${e instanceof Error ? e.name : "?"}`);
    return fail(UNREACHABLE);
  }
}

async function planStatus(
  ctx: ToolCtx,
  row: DraftRow,
  platform: Platform,
  target: Target,
  deps: ReelDeps,
): Promise<ToolResult<MakeJobOutput>> {
  const draftId = row.id;
  const where = PLATFORM_NAME[platform];
  const made = madeFor(readMedia(row.media), platform, target.kind);
  const jobs = inFlight(row.reelJobId, platform, target.kind);
  const all = (fields: Pick<MakeJobOutput, "state"> & Partial<MakeJobOutput>) =>
    output(draftId, platform, target, target.items, fields);

  if (!jobs.length) {
    if (made.length) {
      return ok(
        all({ state: "done", media: made }),
        `Made: ${made.length} AI ${noun(target.kind, made.length)} for ${where}, saved on the idea.`,
      );
    }
    return fail(
      `Nothing is being made for this idea on ${where}. Call june_make with platform "${platform}" and confirm true first.`,
    );
  }

  const settled: string[] = [];
  const fresh: MediaItem[] = [];
  let pending = 0;
  let failed = 0;
  let blocked = false;
  let running = false;
  try {
    for (const entry of jobs) {
      const { job, result } = await checkJob(ctx, entry.jobId, deps);
      const url = VideoUrl.safeParse(job.resultUrl).data;
      if (result.isError)
        pending++; // a failed check says nothing about the job
      else if (job.status === "failed") {
        failed++;
        settled.push(entry.raw);
        if (job.statusWord === "nsfw") blocked = true;
      } else if (job.status === "done" || (job.status === null && url)) {
        settled.push(entry.raw);
        if (url) fresh.push({ platform, kind: target.kind, index: entry.index, url });
        else failed++;
      } else {
        pending++;
        if (job.status === "running") running = true;
      }
    }
  } catch (e) {
    // Entries stay on the draft, so the next check picks up where this one stopped.
    if (e instanceof NotConnectedError) {
      return connectResult(ctx, all({ state: "needs_connect", media: made }));
    }
    deps.log(`higgsfield status threw: ${e instanceof Error ? e.name : "?"}`);
    return fail(UNREACHABLE);
  }

  const media = settled.length
    ? madeFor(
        await saveJobs(ctx, draftId, { remove: settled, media: fresh }),
        platform,
        target.kind,
      )
    : made;
  const failNote = failed
    ? `${failed} ${noun(target.kind, failed)} failed${blocked ? " (blocked by Higgsfield)" : ""}. Call june_make again to retry ${failed === 1 ? "it" : "them"}.`
    : null;

  if (pending > 0) {
    return ok(
      all({
        state: running ? "running" : "queued",
        media,
        ...(failNote ? { reason: failNote } : {}),
      }),
      `Still making them (${media.length} of ${target.items.length} ready for ${where}). Wait a little, then call june_make_status again.`,
    );
  }
  if (!media.length) {
    const reason = blocked
      ? "Higgsfield blocked this."
      : `Higgsfield couldn't make ${failed === 1 ? "it" : "them"}.`;
    return ok(all({ state: "failed", reason, media }), reason);
  }
  return ok(
    all({ state: "done", media, ...(failNote ? { reason: failNote } : {}) }),
    `Ready: ${media.length} AI ${noun(target.kind, media.length)} for ${where}, saved on the idea.${failNote ? ` ${failNote}` : ""}`,
  );
}

// ---------- Older Reels (no plan): vertical 9:16, as before ----------

const totalSeconds = (clips: ClipRequest[]) =>
  clips.length ? clips.reduce((sum, c) => sum + c.seconds, 0) : null;

async function makeReel(
  ctx: ToolCtx,
  row: DraftRow,
  confirm: boolean,
  deps: ReelDeps,
): Promise<ToolResult<ReelJobOutput>> {
  const draftId = row.id;
  const reel = ReelPlan.safeParse(row.reel).data;
  if (!reel) {
    return fail(
      "This draft has no Reel plan. Show it again with june_show in a video format with its plan, then call june_make.",
    );
  }
  const clips = reelClips(reel);
  if (!clips.length) {
    return fail(
      'This Reel plan has nothing for Higgsfield to make: add B-roll with source "ai" and a prompt, or shots, then show it again with june_show.',
    );
  }
  const seconds = totalSeconds(clips);
  const base = { draftId, credits: null, seconds, clips: clips.length };

  // Already made, or already being made: never pay twice for one tap.
  const savedUrl = VideoUrl.safeParse(row.videoUrl).data;
  if (savedUrl) {
    return ok(
      { ...base, state: "done", videoUrl: savedUrl, videoUrls: [savedUrl] },
      "This Reel is ready.",
    );
  }
  if (row.reelJobId && (row.reelStatus === "queued" || row.reelStatus === "running")) {
    return ok({ ...base, state: row.reelStatus }, "This Reel is already being made.");
  }

  try {
    if (!confirm) {
      const items: MakeItem[] = clips.map((clip, index) => ({
        index,
        seconds: clip.seconds,
        args: (getCost) => generateArgs(clip, REEL_FRAME, getCost),
      }));
      const est = await estimateCost(
        ctx,
        { tool: HIGGSFIELD.generateTool, estimateTool: HIGGSFIELD.estimateTool },
        items,
        deps,
      );
      if ("refused" in est) {
        return ok(
          { ...base, state: "failed", reason: est.refused },
          "Higgsfield refused this Reel.",
        );
      }
      const { credits } = est;
      return ok(
        { ...base, credits, state: "estimate" },
        `${credits === null ? "Higgsfield didn't say the cost" : `About ${credits} Higgsfield credits`} for ${clips.length} clip${clips.length === 1 ? "" : "s"}. Ask the creator, and call june_make (platform "instagram") with confirm true only if they agree.`,
      );
    }

    // One generate_video call per clip (each returns its own job id).
    const ids: string[] = [];
    let credits: number | null = 0;
    for (const clip of clips) {
      const result = await call(
        ctx,
        deps,
        HIGGSFIELD.generateTool,
        generateArgs(clip, REEL_FRAME, false),
      );
      deps.log(`higgsfield ${HIGGSFIELD.generateTool} → ${shapeOf(result)}`);
      const job = parseJob(result);
      if (result.isError || !job.jobId) {
        if (ids.length) break; // keep the clips that started
        return ok(
          {
            ...base,
            state: "failed",
            reason: result.isError
              ? short(resultReason(result))
              : "Higgsfield didn't return a job id.",
          },
          "Higgsfield didn't start the Reel.",
        );
      }
      ids.push(job.jobId);
      credits = credits === null || job.credits === null ? null : credits + job.credits;
    }
    await ctx.db
      .update(drafts)
      .set({ reelJobId: joinJobIds(ids), reelStatus: "queued", updatedAt: ctx.now() })
      .where(whereDraft(ctx, draftId));
    return ok(
      { ...base, credits: credits || null, clips: ids.length, state: "queued" },
      'Making the Reel on Higgsfield (usually 1–3 minutes). Check it with june_make_status (platform "instagram") after a short wait; the June card also shows the progress.',
    );
  } catch (e) {
    if (e instanceof NotConnectedError) return connectResult(ctx, base);
    deps.log(`higgsfield call threw: ${e instanceof Error ? e.name : "?"}`);
    return fail(UNREACHABLE);
  }
}

async function reelStatus(
  ctx: ToolCtx,
  row: DraftRow,
  deps: ReelDeps,
): Promise<ToolResult<ReelJobOutput>> {
  const draftId = row.id;
  const reel = ReelPlan.safeParse(row.reel).data;
  const ids = splitJobIds(row.reelJobId);
  const base = {
    draftId,
    credits: null,
    seconds: reel ? totalSeconds(reelClips(reel)) : null,
    clips: ids.length || null,
  };

  const savedUrl = VideoUrl.safeParse(row.videoUrl).data;
  if (savedUrl && row.reelStatus !== "running" && row.reelStatus !== "queued") {
    return ok(
      { ...base, state: "done", videoUrl: savedUrl, videoUrls: [savedUrl] },
      "This Reel is ready.",
    );
  }
  if (!ids.length) {
    return fail(
      'No Reel is being made for this draft. Call june_make with platform "instagram" and confirm true first.',
    );
  }
  if (row.reelStatus === "failed") {
    return ok({ ...base, state: "failed", reason: "Higgsfield couldn't make it." }, "Failed.");
  }

  const where = whereDraft(ctx, draftId);
  const now = ctx.now();
  const urls: string[] = [];
  let pending = 0;
  let failed = 0;
  let blocked = false;
  let running = false;
  try {
    for (const id of ids) {
      const { job, result } = await checkJob(ctx, id, deps);
      const url = VideoUrl.safeParse(job.resultUrl).data;
      if (result.isError)
        pending++; // a failed check says nothing about the job
      else if (job.status === "failed") {
        failed++;
        if (job.statusWord === "nsfw") blocked = true;
      } else if (job.status === "done" || (job.status === null && url)) {
        if (url) urls.push(url);
        else failed++;
      } else {
        pending++;
        if (job.status === "running") running = true;
      }
    }
  } catch (e) {
    if (e instanceof NotConnectedError) return connectResult(ctx, base);
    deps.log(`higgsfield status threw: ${e instanceof Error ? e.name : "?"}`);
    return fail(UNREACHABLE);
  }

  if (pending > 0) {
    const state = running ? "running" : "queued";
    if (state !== row.reelStatus) {
      await ctx.db.update(drafts).set({ reelStatus: state, updatedAt: now }).where(where);
    }
    return ok(
      { ...base, state },
      "Still making the Reel. Wait a little, then call june_make_status again.",
    );
  }
  if (!urls.length) {
    const reason = blocked
      ? "Higgsfield blocked this video."
      : failed && ids.length > 1
        ? "Higgsfield couldn't make these clips."
        : "Higgsfield couldn't make it.";
    await ctx.db.update(drafts).set({ reelStatus: "failed", updatedAt: now }).where(where);
    return ok({ ...base, state: "failed", reason }, reason);
  }
  const [first] = urls as [string, ...string[]];
  await ctx.db
    .update(drafts)
    .set({ videoUrl: first, reelStatus: "done", updatedAt: now })
    .where(where);
  return ok(
    {
      ...base,
      state: "done",
      videoUrl: first,
      videoUrls: urls,
      ...(failed ? { reason: `${failed} clip${failed === 1 ? "" : "s"} failed.` } : {}),
    },
    "The Reel is ready.",
  );
}

/** An older Reel's result as a june_make result: always Instagram, always video. */
function asMake(result: ToolResult<ReelJobOutput>): ToolResult<MakeJobOutput> {
  if (result.isError) return result;
  return {
    ...result,
    structuredContent: { ...result.structuredContent, platform: "instagram", kind: "video" },
  };
}

// ---------- The tools ----------

export async function juneMake(
  ctx: ToolCtx,
  input: unknown,
  deps: ReelDeps = defaultReelDeps,
): Promise<ToolResult<MakeJobOutput>> {
  const parsed = MakeInput.safeParse(input);
  if (!parsed.success) return fail(describeIssues(parsed.error, MAKE_TOOL_NAMES.make, MAKE_HINT));
  const { draftId, platform, confirm } = parsed.data;
  const row = await loadDraft(ctx, draftId);
  if (!row) return fail(NO_DRAFT);
  if (isOlderReel(row)) {
    if (platform !== "instagram") return fail(REEL_IS_INSTAGRAM);
    return asMake(await makeReel(ctx, row, confirm, deps));
  }
  const target = planTarget(row, platform);
  if (typeof target === "string") return fail(target);
  return makePlan(ctx, row, platform, target, confirm, deps);
}

export async function juneMakeStatus(
  ctx: ToolCtx,
  input: unknown,
  deps: ReelDeps = defaultReelDeps,
): Promise<ToolResult<MakeJobOutput>> {
  const parsed = MakeStatusInput.safeParse(input);
  if (!parsed.success) {
    return fail(describeIssues(parsed.error, MAKE_TOOL_NAMES.status, STATUS_HINT));
  }
  const { draftId, platform } = parsed.data;
  const row = await loadDraft(ctx, draftId);
  if (!row) return fail(NO_DRAFT);
  if (isOlderReel(row)) {
    if (platform !== "instagram") return fail(REEL_IS_INSTAGRAM);
    return asMake(await reelStatus(ctx, row, deps));
  }
  const target = planTarget(row, platform);
  if (typeof target === "string") return fail(target);
  return planStatus(ctx, row, platform, target, deps);
}

/** The platform an alias call makes for: Instagram when the idea is for it, else X. */
const aliasPlatform = (row: DraftRow): Platform => (isFor(row, "instagram") ? "instagram" : "x");

/** Card-only alias (cards opened before june_make): an older Reel as before, else june_make. */
export async function juneMakeReel(
  ctx: ToolCtx,
  input: unknown,
  deps: ReelDeps = defaultReelDeps,
): Promise<ToolResult<ReelJobOutput>> {
  const parsed = MakeReelInput.safeParse(input);
  if (!parsed.success) {
    return fail(
      describeIssues(
        parsed.error,
        REEL_TOOL_NAMES.make,
        "Send draftId (a uuid from june_show) and confirm (false for the cost, true to start).",
      ),
    );
  }
  const { draftId, confirm } = parsed.data;
  const row = await loadDraft(ctx, draftId);
  if (!row) return fail(NO_DRAFT);
  if (row.plan === null) return makeReel(ctx, row, confirm, deps);
  const platform = aliasPlatform(row);
  const target = planTarget(row, platform);
  if (typeof target === "string") return fail(target);
  return makePlan(ctx, row, platform, target, confirm, deps);
}

/** Card-only alias of june_make_status, as juneMakeReel. */
export async function juneReelStatus(
  ctx: ToolCtx,
  input: unknown,
  deps: ReelDeps = defaultReelDeps,
): Promise<ToolResult<ReelJobOutput>> {
  const parsed = ReelStatusInput.safeParse(input);
  if (!parsed.success) {
    return fail(
      describeIssues(parsed.error, REEL_TOOL_NAMES.status, "Send draftId (a uuid from june_show)."),
    );
  }
  const row = await loadDraft(ctx, parsed.data.draftId);
  if (!row) return fail(NO_DRAFT);
  if (row.plan === null) return reelStatus(ctx, row, deps);
  const platform = aliasPlatform(row);
  const target = planTarget(row, platform);
  if (typeof target === "string") return fail(target);
  return planStatus(ctx, row, platform, target, deps);
}
