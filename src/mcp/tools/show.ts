/**
 * june_show: checks and stores the ideas (idempotent) and renders the June card (plans/03,
 * plans/13). Every new idea has a format and its plan (`video`, `image`, or none for text); older
 * drafts (xText, reel, no format) keep working. `ask` shows the format picker instead of ideas.
 * structuredContent stays tiny; everything the card needs goes in `_meta` (CardMeta).
 */
import { createHash } from "node:crypto";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import {
  CardMeta,
  type ContentFormats,
  type Draft,
  type DraftInput,
  Format,
  type Frame,
  ImageFrame,
  ImagePlan,
  isImageFormat,
  isVideoFormat,
  MediaItem,
  type Platform,
  ReelPlan,
  type SavedFrames,
  ShowInput,
  type ShowOutput,
  VideoFrame,
  VideoPlan,
  VideoUrl,
} from "@/core/contracts";
import { creators, drafts, rules } from "@/db/schema";
import { FORMAT_INFO, formatsFor, frameFor, MAX_VIDEO_SECONDS } from "@/formats/catalog";
import { applyPick, currentPick, formatState, readContentFormats } from "@/formats/state";
import { trimText } from "@/learn";
import { fail, type JuneDb, ok, RECONNECT, type ToolCtx, type ToolResult } from "../ctx";
import { describeIssues } from "./issues";

/** What drafts.plan holds: the idea's plan, with a frame filled in for each of its platforms. */
export type StoredPlan = { video: VideoPlan } | { image: ImagePlan };

type Frames = Partial<Record<Platform, Frame>>;

/**
 * sha256(creatorId + xText + igCaption), plus the format and the plan as written when either is
 * present: showing the same idea twice stores one row (plans/04), the same text in two formats is
 * two rows, and a legacy draft (no format, no plan) keeps the key it always had.
 */
export function idemKey(
  creatorId: string,
  d: { xText: string; igCaption: string; format?: Format; plan?: StoredPlan },
): string {
  let s = `${creatorId}\n${d.xText}\n${d.igCaption}`;
  if (d.format || d.plan) s += `\n${d.format ?? ""}\n${JSON.stringify(d.plan ?? null)}`;
  return createHash("sha256").update(s).digest("hex");
}

const SHOW_HINT =
  "Send ask {suggested, why} to show the format picker, or 1–3 drafts (or a profile). Each draft has format, trend, why (≤ 160), an integer score 1–10, xText (≤ 280) for X and igCaption (≤ 2200) for Instagram, only for platforms the creator has a handle for, and its plan: video {hook {say, onScreen}, seconds, beats [{at, say?, show, source, prompt?}], ending, references?} for a video format, image {takeaway, slides [{headline, visual, source, prompt?}]} for diagram or carousel, nothing for text (X only). Then call june_show again.";

const NAME: Record<Platform, string> = { x: "X", instagram: "Instagram" };
const PLATFORMS: readonly Platform[] = ["x", "instagram"];
const VIDEO_LIST = "demo_video, podcast_clip, talking_video or ai_video";
/** Instagram carousels take only these (R§2: help.instagram.com/269314186824048). */
const IG_CAROUSEL_ASPECTS: readonly string[] = ["1:1", "4:5", "3:4"];
/** Seedance clips are 4–15 s (R§7), so one AI beat runs that long. */
const AI_SHOT = { min: 4, max: 15 } as const;
/** References must come from a june_research call this recent (plans/13). */
const RESEARCH_FRESH_MS = 24 * 60 * 60 * 1000;

/** Platforms an idea is for: X when it has xText, Instagram when it has igCaption (or a legacy reel). */
function platformsOf(d: DraftInput): Platform[] {
  return PLATFORMS.filter((p) => (p === "x" ? Boolean(d.xText) : Boolean(d.igCaption || d.reel)));
}

/** The plan as Claude wrote it (for the idem key), or undefined for text and legacy drafts. */
function writtenPlan(d: DraftInput): StoredPlan | undefined {
  if (!d.format) return undefined;
  if (isVideoFormat(d.format) && d.video) return { video: d.video };
  if (isImageFormat(d.format) && d.image) return { image: d.image };
  return undefined;
}

/**
 * The plan to store: the written plan with a frame for each platform of the idea, from
 * frameFor (what Claude asked, else the creator's saved frame, else June's recommendation). A
 * saved frame of the wrong kind falls back to the recommendation.
 */
function storedPlan(d: DraftInput, saved: SavedFrames): StoredPlan | undefined {
  const plan = writtenPlan(d);
  const format = d.format;
  if (!plan || !format) return undefined;
  const fill = <F>(schema: z.ZodType<F>, asked: Frames | undefined) => {
    const out: Partial<Record<Platform, F>> = {};
    for (const p of platformsOf(d)) {
      const f =
        schema.safeParse(frameFor(format, p, asked, saved)).data ??
        schema.safeParse(FORMAT_INFO[format].recommended[p]).data;
      if (f !== undefined) out[p] = f;
    }
    return out;
  };
  return "video" in plan
    ? { video: { ...plan.video, frames: fill(VideoFrame, plan.video.frames) } }
    : { image: { ...plan.image, frames: fill(ImageFrame, plan.image.frames) } };
}

function framesOf(plan: StoredPlan | undefined): Frames {
  if (!plan) return {};
  return ("video" in plan ? plan.video.frames : plan.image.frames) ?? {};
}

/** A URL compared loosely: no scheme, "www."/"m." or trailing slash, so a copied link still matches. */
function sameVideo(u: string): string {
  try {
    const url = new URL(u.trim());
    const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
    return `${host}${url.pathname.replace(/\/+$/, "")}${url.search}`;
  } catch {
    return u.trim();
  }
}

const LastResearch = z.object({ at: z.string(), urls: z.array(z.string()) });

/** Reference urls from the creator's june_research in the last 24 h, or null when there was none. */
export function recentResearchUrls(raw: unknown, now: Date): string[] | null {
  const r = LastResearch.safeParse(raw).data;
  if (!r) return null;
  const at = Date.parse(r.at);
  if (!Number.isFinite(at) || now.getTime() - at > RESEARCH_FRESH_MS) return null;
  return r.urls;
}

function handleProblems(
  d: DraftInput,
  creator: { x: string | null; instagram: string | null },
): string[] {
  const out: string[] = [];
  if (d.xText && !creator.x) out.push("the creator has no X handle, so leave out xText.");
  if ((d.igCaption || d.reel) && !creator.instagram) {
    out.push(
      `the creator has no Instagram handle, so leave out ${d.reel ? "reel and igCaption" : "igCaption"}.`,
    );
  }
  return out;
}

/**
 * Every new idea names its format (plans/13): text is one option, never what an idea falls back to.
 * Older drafts (no format) still render from the database and in cards already shown.
 */
function legacyProblems(d: DraftInput): string[] {
  if (d.video) return [`add format (${VIDEO_LIST}) to go with video.`];
  if (d.image) return ["add format (diagram or carousel) to go with image."];
  if (d.reel) {
    return [
      "reel is for older drafts: send format (e.g. talking_video or ai_video) with a video plan, and igCaption as the Instagram caption.",
    ];
  }
  return [
    `add format: what to make (${VIDEO_LIST}, diagram, carousel, or text only when the creator asked for a text post), with its plan.`,
  ];
}

function videoProblems(
  format: Format,
  v: VideoPlan,
  platforms: Platform[],
  researchUrls: string[] | null,
): string[] {
  const out: string[] = [];
  const info = FORMAT_INFO[format];
  if (v.beats[0]?.source === "graphic") {
    out.push(
      "open on a face or the product moving, not a graphic: make beats.0 film or screen (a face beats a text card about 6×).",
    );
  }
  const ordered = v.beats.every((b, j) => j === 0 || b.at > (v.beats[j - 1]?.at ?? -1));
  if (!ordered) {
    out.push("put beats in time order: each beat's `at` must be later than the one before.");
  }
  const lastAt = v.beats.at(-1)?.at ?? 0;
  if (lastAt >= v.seconds) {
    out.push(
      `every beat must start before seconds (${v.seconds}): fix the last beat's at or seconds.`,
    );
  }
  if (ordered && lastAt < v.seconds) {
    v.beats.forEach((b, j) => {
      if (b.source !== "ai") return;
      const len = (v.beats[j + 1]?.at ?? v.seconds) - b.at;
      if (len < AI_SHOT.min || len > AI_SHOT.max) {
        out.push(
          `beats.${j} is an AI shot of ${len} s, and AI shots run ${AI_SHOT.min}–${AI_SHOT.max} s: move the next beat's at, or split it into two beats.`,
        );
      }
    });
  }
  const s = info.seconds;
  if (s && v.seconds < s.min) {
    out.push(
      `a ${info.label.toLowerCase()} runs at least ${s.min} s (best ${s.target[0]}–${s.target[1]} s): raise seconds.`,
    );
  }
  for (const p of platforms) {
    const cap = MAX_VIDEO_SECONDS[p];
    if (v.seconds > cap) {
      out.push(
        `${NAME[p]} takes at most ${cap} s ${p === "x" ? "on a free account" : "for a recommended Reel"}: cut seconds to ${cap} or less.`,
      );
    }
  }
  if (researchUrls && researchUrls.length > 0) {
    const known = new Set(researchUrls.map(sameVideo));
    if (!v.references?.some((r) => known.has(sameVideo(r.url)))) {
      out.push(
        "cite at least one video from the last june_research in video.references (title, url as returned, why).",
      );
    }
  }
  return out;
}

function imageProblems(format: Format, img: ImagePlan, frames: Frames): string[] {
  const out: string[] = [];
  const info = FORMAT_INFO[format];
  const n = img.slides.length;
  if (info.slides && (n < info.slides.min || n > info.slides.max)) {
    const unit = format === "carousel" ? "slides" : "images";
    out.push(
      `a ${info.label.toLowerCase()} has ${info.slides.min}–${info.slides.max} ${unit}, not ${n}.`,
    );
  }
  const ig = frames.instagram;
  if (ig && (format === "carousel" || n > 1) && !IG_CAROUSEL_ASPECTS.includes(ig.aspect)) {
    out.push(
      `an Instagram carousel must be 1:1, 4:5 or 3:4, all slides the same: set image.frames.instagram to {aspect: "4:5", resolution: "${ig.resolution}"}.`,
    );
  }
  return out;
}

function formatProblems(
  d: DraftInput,
  format: Format,
  researchUrls: string[] | null,
  saved: SavedFrames,
): string[] {
  const out: string[] = [];
  if (d.reel) {
    out.push("reel is for older drafts only: put the plan in video and the caption in igCaption.");
  }
  if (format === "text") {
    if (d.igCaption || d.reel) {
      out.push(
        "text is X only: leave out igCaption, or pick a video or image format for Instagram.",
      );
    }
    if (d.video || d.image) {
      out.push("text has no plan: leave out video and image, or set format to what the plan is.");
    }
    if (!d.xText) out.push("text needs xText (≤ 280 chars).");
    return out;
  }
  if (!d.xText && !d.igCaption) {
    out.push(
      "send xText for X and/or igCaption for Instagram, only for platforms the creator has a handle for.",
    );
  }
  const platforms = platformsOf(d);
  if (isVideoFormat(format)) {
    if (d.image) out.push(`a ${format} uses video, not image: leave out image.`);
    if (!d.video) {
      out.push(`a ${format} needs video {hook, seconds, beats, ending}.`);
      return out;
    }
    out.push(...videoProblems(format, d.video, platforms, researchUrls));
  } else {
    if (d.video) out.push(`a ${format} uses image, not video: leave out video.`);
    if (!d.image) {
      out.push(`a ${format} needs image {takeaway, slides}.`);
      return out;
    }
    out.push(...imageProblems(format, d.image, framesOf(storedPlan(d, saved))));
  }
  return out;
}

/**
 * What is wrong with each draft, or [] when nothing is (replaces platformProblems). A draft is
 * for X when it has xText and for Instagram when it has igCaption (or a legacy reel), only for
 * platforms the creator has a handle for. A new draft has a format and its plan, and the plan
 * follows the research rules (plans/13 "The checks"). `saved` is the creator's saved frames.
 */
export function planProblems(
  list: DraftInput[],
  creator: { x: string | null; instagram: string | null },
  lastResearchUrls: string[] | null,
  saved: SavedFrames = {},
): string[] {
  const problems: string[] = [];
  list.forEach((d, i) => {
    const found = [
      ...handleProblems(d, creator),
      ...(d.format ? formatProblems(d, d.format, lastResearchUrls, saved) : legacyProblems(d)),
    ];
    for (const p of found) problems.push(`drafts.${i}: ${p}`);
  });
  return problems;
}

/** Why a frame that differs from June's recommendation may not fit the platform. */
function frameReason(format: Format, platform: Platform, frame: Frame, rec: Frame): string {
  const info = FORMAT_INFO[format];
  if (info.kind === "video" && platform === "instagram") {
    return `shows letterboxed in Reels (${rec.aspect} fills the screen)`;
  }
  if (info.kind === "video") {
    return rec.aspect === "16:9"
      ? "loses width (16:9 keeps the screen or both faces in frame and plays inline on X)"
      : "differs from June's 9:16 (X favours vertical for short videos)";
  }
  if (platform === "instagram" && !IG_CAROUSEL_ASPECTS.includes(frame.aspect)) {
    return `is cropped to 3:4 in the grid (${rec.aspect} fills the feed)`;
  }
  return `differs from June's ${rec.aspect}`;
}

/**
 * One note per frame whose aspect differs from June's recommendation for that format and
 * platform: a warning, never a refusal (plans/13 "Frames: the creator decides").
 */
export function frameNotes(list: DraftInput[], resolved: Frames[]): string[] {
  const notes: string[] = [];
  list.forEach((d, i) => {
    if (!d.format) return;
    const info = FORMAT_INFO[d.format];
    for (const p of PLATFORMS) {
      const frame = resolved[i]?.[p];
      const rec = info.recommended[p];
      if (!frame || !rec || frame.aspect === rec.aspect) continue;
      const reason = frameReason(d.format, p, frame, rec);
      notes.push(
        trimText(
          `drafts.${i}: ${info.label} at ${frame.aspect} on ${NAME[p]} ${reason}. Kept as chosen.`,
          200,
        ),
      );
    }
  });
  return notes;
}

/** The texts stored for a draft: "" for a platform it is not for; a legacy Reel's caption for Instagram. */
function storedTexts(d: DraftInput): { xText: string; igCaption: string } {
  return { xText: d.xText ?? "", igCaption: d.reel?.caption ?? d.igCaption ?? "" };
}

/** The card's format for an older row: a Reel with A-roll is a talking video, else an AI video; xText alone is text. */
function legacyFormat(xText: string, reel: ReelPlan | undefined): Format | undefined {
  if (reel) return reel.aroll?.length ? "talking_video" : "ai_video";
  return xText ? "text" : undefined;
}

const MediaList = z.array(MediaItem).max(40);

/** Records `format` as a pick unless one was made in this sitting (6 h). Row-locked, so two calls add one. */
async function recordPick(
  db: JuneDb,
  creatorId: string,
  format: Format,
  now: Date,
): Promise<ContentFormats> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ cf: creators.contentFormats })
      .from(creators)
      .where(eq(creators.id, creatorId))
      .for("update");
    const cf = readContentFormats(row?.cf);
    if (currentPick(cf, now) !== null) return cf;
    const next = applyPick(cf, format, now);
    await tx.update(creators).set({ contentFormats: next }).where(eq(creators.id, creatorId));
    return next;
  });
}

export async function juneShow(ctx: ToolCtx, input: unknown): Promise<ToolResult<ShowOutput>> {
  const parsed = ShowInput.safeParse(input);
  if (!parsed.success) {
    return fail(describeIssues(parsed.error, "june_show", SHOW_HINT));
  }
  const { db, creatorId } = ctx;
  const { layout, ask } = parsed.data;
  const list = parsed.data.drafts ?? [];
  const now = ctx.now();

  const [found] = await db
    .select({
      x: creators.xHandle,
      instagram: creators.igHandle,
      contentFormats: creators.contentFormats,
      lastResearch: creators.lastResearch,
    })
    .from(creators)
    .where(eq(creators.id, creatorId))
    .limit(1);
  if (!found) return fail(RECONNECT);
  const creator = { x: found.x, instagram: found.instagram };
  let cf = readContentFormats(found.contentFormats);

  if (ask) {
    if (list.length > 0) {
      return fail(
        "june_show: send ask (the format picker) or drafts, not both. Show the picker first; when the creator picks, call june_show with 1–3 ideas in that format.",
      );
    }
    const can = formatsFor({ x: Boolean(creator.x), instagram: Boolean(creator.instagram) });
    if (can.length === 0) {
      return fail(
        "june_show: the creator has no X or Instagram handle yet. Save one with june_remember kind handles, then call june_show again.",
      );
    }
    if (!can.includes(ask.suggested)) {
      return fail(
        `june_show: ask.suggested ${ask.suggested} can't be posted by this creator (text is X only, and they have no X handle). Suggest one of ${can.join(", ")}, then call june_show again.`,
      );
    }
  }

  const problems = planProblems(
    list,
    creator,
    recentResearchUrls(found.lastResearch, now),
    cf.frames,
  );
  if (problems.length > 0) {
    return fail(
      trimText(`june_show: ${problems.slice(0, 6).join(" ")} Then call june_show again.`, 1000),
    );
  }

  // Store idempotently: insert what is new, then read back every row for these drafts. A legacy
  // draft shown again with a Reel plan gains it; a new one shown again keeps its stored plan
  // (with any frame the creator changed). A profile-only or picker card stores nothing here.
  const prepared = list.map((d) => {
    const texts = storedTexts(d);
    const written = writtenPlan(d);
    const plan = storedPlan(d, cf.frames);
    const key = idemKey(creatorId, {
      ...texts,
      ...(d.format ? { format: d.format } : {}),
      ...(written ? { plan: written } : {}),
    });
    return { d, texts, plan, key };
  });
  const unique = [...new Map(prepared.map((k) => [k.key, k])).values()];
  if (unique.length > 0) {
    await db
      .insert(drafts)
      .values(
        unique.map(({ d, texts, plan, key }) => ({
          creatorId,
          ...texts,
          trend: d.trend,
          why: d.why,
          score: d.score,
          reel: d.reel ?? null,
          format: d.format ?? null,
          plan: plan ?? null,
          status: "shown" as const,
          idemKey: key,
        })),
      )
      .onConflictDoUpdate({
        target: drafts.idemKey,
        set: { reel: sql`coalesce(excluded.reel, ${drafts.reel})` },
      });
  }
  const rows =
    unique.length === 0
      ? []
      : await db
          .select()
          .from(drafts)
          .where(
            and(
              eq(drafts.creatorId, creatorId),
              inArray(
                drafts.idemKey,
                unique.map((u) => u.key),
              ),
            ),
          );
  const byKey = new Map(rows.map((r) => [r.idemKey, r]));
  const cardDrafts: Draft[] = [];
  for (const { key } of unique) {
    const r = byKey.get(key);
    if (!r) throw new Error("draft row missing after insert");
    // jsonb and text come back untyped: a plan or link that no longer validates is left out.
    const reel = ReelPlan.safeParse(r.reel).data;
    const video = VideoPlan.safeParse(r.plan?.video).data;
    const image = ImagePlan.safeParse(r.plan?.image).data;
    const media = MediaList.safeParse(r.media).data;
    const videoUrl = VideoUrl.safeParse(r.videoUrl).data;
    const format = Format.safeParse(r.format).data ?? legacyFormat(r.xText, reel);
    cardDrafts.push({
      id: r.id,
      ...(format ? { format } : {}),
      ...(r.xText ? { xText: r.xText } : {}),
      ...(r.igCaption ? { igCaption: r.igCaption } : {}),
      trend: r.trend,
      why: r.why,
      score: r.score,
      status: r.status,
      ...(video ? { video } : {}),
      ...(image ? { image } : {}),
      ...(reel ? { reel } : {}),
      ...(videoUrl ? { videoUrl } : {}),
      ...(media?.length ? { media } : {}),
    });
  }

  // Picks made in chat count (plans/13): the first format shown, unless one was picked this sitting.
  const picked = list.find((d) => d.format)?.format;
  if (picked && currentPick(cf, now) === null) cf = await recordPick(db, creatorId, picked, now);

  // A pattern the creator already decided is never proposed again, even if the model passes it.
  let ruleProposal = parsed.data.ruleProposal;
  let proposalSkipped = false;
  if (ruleProposal) {
    const [decided] = await db
      .select({ id: rules.id })
      .from(rules)
      .where(
        and(
          eq(rules.creatorId, creatorId),
          eq(rules.observationKey, ruleProposal.observationKey),
          ne(rules.status, "proposed"),
        ),
      )
      .limit(1);
    if (decided) {
      ruleProposal = undefined;
      proposalSkipped = true;
    }
  }

  const profile = parsed.data.profile;
  const base: Omit<CardMeta, "openui"> = {
    drafts: cardDrafts,
    ...(ruleProposal ? { ruleProposal } : {}),
    creator,
    ...(profile ? { profile } : {}),
    ...(ask ? { ask } : {}),
    format: formatState(cf, now),
  };

  let openui: string | null = null;
  let usedCustomLayout = false;
  let layoutErrors: string[] = [];
  if (layout?.trim()) {
    try {
      const check = ctx.card.validateOpenUI(layout);
      if (check.ok) {
        openui = layout;
        usedCustomLayout = true;
      } else {
        layoutErrors = check.errors.length > 0 ? check.errors : ["the layout did not parse"];
      }
    } catch {
      layoutErrors = ["June could not check this layout right now, so the default card was used"];
    }
  }
  if (openui === null) {
    try {
      openui = ctx.card.draftsToOpenUI(base);
    } catch {
      return fail(
        "June saved the drafts but could not build the card. Show the drafts to the creator as plain text this time; calling june_show again may work later.",
      );
    }
  }
  layoutErrors = layoutErrors.slice(0, 5).map((e) => trimText(e, 300));

  const frameWarnings = frameNotes(
    list,
    prepared.map((p) => framesOf(p.plan)),
  ).slice(0, 6);

  const n = cardDrafts.length;
  const notes: string[] = [];
  if (ask) {
    notes.push(
      "Showing the format picker in the June card. When the creator taps a format, the card saves it and sends their pick as a chat message: then write 1–3 ideas in that format (june_research first for a video).",
    );
  } else {
    notes.push(
      n > 0
        ? `Showing ${n} draft${n === 1 ? "" : "s"} in the June card; the creator posts from there (June never posts for them).`
        : "Showing the June card.",
    );
  }
  if (profile) {
    notes.push(
      "The profile is shown first: the creator taps Looks right or edits it; the card saves it and tells you.",
    );
  }
  if (frameWarnings.length > 0) notes.push(`Frame notes: ${frameWarnings.join(" ")}`);
  if (usedCustomLayout) notes.push("Custom layout used.");
  if (layoutErrors.length > 0) {
    notes.push(
      `Custom layout rejected (${layoutErrors.join("; ")}); the default card was shown. Fix the layout using june_ui_guide, or omit layout.`,
    );
  }
  if (proposalSkipped) notes.push("Rule proposal skipped: the creator already decided that one.");

  const output: ShowOutput = {
    draftIds: cardDrafts.map((d) => d.id),
    usedCustomLayout,
    layoutErrors,
    ...(frameWarnings.length > 0 ? { notes: frameWarnings } : {}),
  };
  // Card chrome, not part of the OpenUI program: a bad or missing URL just hides the link.
  const dashboardUrl = CardMeta.shape.dashboardUrl.safeParse(ctx.dashboardUrl()).data;
  const meta: CardMeta = { openui, ...base, ...(dashboardUrl ? { dashboardUrl } : {}) };
  return ok(output, trimText(notes.join(" "), 1000), meta);
}
