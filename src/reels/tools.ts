/**
 * Tools that make a Reel on the creator's Higgsfield account. Claude calls them when the creator
 * asks for a Reel, and the card's Make this Reel button calls them too (visibility model + app):
 * - june_make_reel {draftId, confirm}: confirm=false asks Higgsfield for the credit cost only;
 *   confirm=true submits the plan's clips (each AI B-roll shot, or one video from the older
 *   `shots`), all vertical 9:16, and stores the job ids on the draft.
 * - june_reel_status {draftId}: checks the jobs; when they're done, saves the first video link on
 *   the draft (drafts.video_url) and returns every clip's link.
 * The draft must belong to the creator. Without a Higgsfield connection the result says where to
 * connect it (the June dashboard) instead of failing.
 */
import { and, eq } from "drizzle-orm";
import {
  type ConnectedToolResult,
  NotConnectedError,
  callConnectedTool as realCallConnectedTool,
} from "@/connect";
import { ReelPlan, VideoUrl } from "@/core/contracts";
import { drafts } from "@/db/schema";
import { fail, ok, type ToolCtx, type ToolResult } from "@/mcp/ctx";
import { describeIssues } from "@/mcp/tools/issues";
import {
  type ClipRequest,
  clipParams,
  generateArgs,
  HIGGSFIELD,
  isUnknownTool,
  joinJobIds,
  parseJob,
  reelClips,
  resultReason,
  shapeOf,
  splitJobIds,
} from "./higgsfield";
import { MakeReelInput, REEL_TOOL_NAMES, ReelJobOutput, ReelStatusInput } from "./schemas";

export { MakeReelInput, REEL_TOOL_NAMES, ReelJobOutput, ReelStatusInput };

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

async function loadDraft(ctx: ToolCtx, draftId: string) {
  const [row] = await ctx.db
    .select({
      id: drafts.id,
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

function connectResult(ctx: ToolCtx, draftId: string, seconds: number | null) {
  const url = ReelJobOutput.shape.url.safeParse(ctx.dashboardUrl()).data;
  const out: ReelJobOutput = {
    draftId,
    state: "needs_connect",
    credits: null,
    seconds,
    needsConnect: "higgsfield",
    ...(url ? { url } : {}),
  };
  return ok(
    out,
    `Higgsfield is not connected to June. Ask the creator to connect it in the June dashboard${url ? ` (${url})` : ""}, then try again.`,
  );
}

function short(reason: string): string {
  const clean = reason.replace(/\s+/g, " ").trim();
  return clean.length > 200 ? `${clean.slice(0, 199)}…` : clean;
}

const totalSeconds = (clips: ClipRequest[]) =>
  clips.length ? clips.reduce((sum, c) => sum + c.seconds, 0) : null;

/** Credits for one clip: estimate_video_cost where Higgsfield has it, else get_cost. */
async function estimateClip(ctx: ToolCtx, clip: ClipRequest, deps: ReelDeps) {
  let result = await deps.callConnectedTool(
    ctx.creatorId,
    HIGGSFIELD.provider,
    HIGGSFIELD.estimateTool,
    {
      params: clipParams(clip),
    },
  );
  deps.log(`higgsfield ${HIGGSFIELD.estimateTool} → ${shapeOf(result)}`);
  if (isUnknownTool(result)) {
    result = await deps.callConnectedTool(
      ctx.creatorId,
      HIGGSFIELD.provider,
      HIGGSFIELD.generateTool,
      generateArgs(clip, true),
    );
    deps.log(`higgsfield ${HIGGSFIELD.generateTool}(get_cost) → ${shapeOf(result)}`);
  }
  return result;
}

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
  const reel = ReelPlan.safeParse(row.reel).data;
  if (!reel) {
    return fail(
      "This draft has no Reel plan. Show it again with june_show including `reel`, then try again.",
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
      let credits: number | null = 0;
      for (const clip of clips) {
        const result = await estimateClip(ctx, clip, deps);
        if (result.isError) {
          return ok(
            { ...base, state: "failed", reason: short(resultReason(result)) },
            "Higgsfield refused this Reel.",
          );
        }
        const c = parseJob(result).credits;
        credits = credits === null || c === null ? null : credits + c;
      }
      return ok(
        { ...base, credits, state: "estimate" },
        `${credits === null ? "Higgsfield didn't say the cost" : `About ${credits} Higgsfield credits`} for ${clips.length} clip${clips.length === 1 ? "" : "s"}. Ask the creator, and call june_make_reel with confirm true only if they agree.`,
      );
    }

    // One generate_video call per clip (each returns its own job id).
    const ids: string[] = [];
    let credits: number | null = 0;
    for (const clip of clips) {
      const result = await deps.callConnectedTool(
        ctx.creatorId,
        HIGGSFIELD.provider,
        HIGGSFIELD.generateTool,
        generateArgs(clip, false),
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
      .where(and(eq(drafts.id, draftId), eq(drafts.creatorId, ctx.creatorId)));
    return ok(
      { ...base, credits: credits || null, clips: ids.length, state: "queued" },
      "Making the Reel on Higgsfield (usually 1–3 minutes). Check it with june_reel_status after a short wait; the June card also shows the progress.",
    );
  } catch (e) {
    if (e instanceof NotConnectedError) return connectResult(ctx, draftId, seconds);
    deps.log(`higgsfield call threw: ${e instanceof Error ? e.name : "?"}`);
    return fail("June couldn't reach Higgsfield just now. Try again in a minute.");
  }
}

async function checkJob(ctx: ToolCtx, jobId: string, deps: ReelDeps) {
  let last: ConnectedToolResult | null = null;
  for (const tool of HIGGSFIELD.statusTools) {
    const result = await deps.callConnectedTool(
      ctx.creatorId,
      HIGGSFIELD.provider,
      tool.name,
      tool.args(jobId),
    );
    deps.log(`higgsfield ${tool.name} → ${shapeOf(result)}`);
    last = result;
    if (!isUnknownTool(result)) break;
  }
  const result = last ?? { content: [], isError: true };
  return { job: parseJob(result), result };
}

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
  const { draftId } = parsed.data;
  const row = await loadDraft(ctx, draftId);
  if (!row) return fail(NO_DRAFT);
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
      "No Reel is being made for this draft. Call june_make_reel with confirm true first.",
    );
  }
  if (row.reelStatus === "failed") {
    return ok({ ...base, state: "failed", reason: "Higgsfield couldn't make it." }, "Failed.");
  }

  const where = and(eq(drafts.id, draftId), eq(drafts.creatorId, ctx.creatorId));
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
    if (e instanceof NotConnectedError) return connectResult(ctx, draftId, base.seconds);
    deps.log(`higgsfield status threw: ${e instanceof Error ? e.name : "?"}`);
    return fail("June couldn't reach Higgsfield just now. Try again in a minute.");
  }

  if (pending > 0) {
    const state = running ? "running" : "queued";
    if (state !== row.reelStatus) {
      await ctx.db.update(drafts).set({ reelStatus: state, updatedAt: now }).where(where);
    }
    return ok(
      { ...base, state },
      "Still making the Reel. Wait a little, then call june_reel_status again.",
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
