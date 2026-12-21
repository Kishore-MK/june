/**
 * june_format (card-only, visibility ["app"]): the creator tapped a format in the picker, said Yes
 * or Not yet to "Make <format> your default?", cleared the default, or changed a frame chip
 * (plans/13 "The flow" and "Frames: the creator decides"). It updates creators.content_formats
 * and, for a frame chip on an idea, that draft's plan frames, in one transaction: both change or
 * neither does. The creator id comes from the token, never from the input.
 */
import { and, eq } from "drizzle-orm";
import {
  type ContentFormats,
  Format,
  FormatInput,
  type FormatState,
  type Frame,
  ImageFrame,
  type Platform,
  TOOL_NAMES,
  VideoFrame,
} from "@/core/contracts";
import { creators, drafts } from "@/db/schema";
import { FORMAT_INFO } from "@/formats/catalog";
import {
  applyDefault,
  applyFrame,
  applyPick,
  applySnooze,
  clearDefault,
  currentPick,
  formatState,
  readContentFormats,
} from "@/formats/state";
import { fail, type JuneDb, ok, RECONNECT, type ToolCtx, type ToolResult } from "../ctx";
import { describeIssues } from "./issues";

const HINT =
  "Send pick (a format), makeDefault (with pick, or after a pick), clearDefault, snooze, or frame {format, platform, aspect, resolution} with an optional draftId.";

const PLATFORM_NAME: Readonly<Record<Platform, string>> = { x: "X", instagram: "Instagram" };
/** What Instagram takes for a carousel (R§2): 1:1, 4:5 or 3:4, every slide the same. */
const IG_CAROUSEL_ASPECTS: readonly string[] = ["1:1", "4:5", "3:4"];

type FrameInput = NonNullable<FormatInput["frame"]>;
type Tx = Parameters<Parameters<JuneDb["transaction"]>[0]>[0];

const label = (f: Format) => FORMAT_INFO[f].label;

/** The creator's format memory (creators.content_formats); empty for an unknown creator. */
export async function loadContentFormats(db: JuneDb, creatorId: string): Promise<ContentFormats> {
  const [row] = await db
    .select({ cf: creators.contentFormats })
    .from(creators)
    .where(eq(creators.id, creatorId))
    .limit(1);
  return readContentFormats(row?.cf);
}

/**
 * The frame, checked against its format's kind (video or image), or why it can't be used. Only
 * what the platform can't take is refused; anything else is the creator's call (plans/13).
 */
export function checkFrame(f: FrameInput): Frame | string {
  const info = FORMAT_INFO[f.format];
  const frame = { aspect: f.aspect, resolution: f.resolution };
  if (info.kind === "text") {
    return "Text posts have no frame. Send frame only for a video, diagram or carousel format.";
  }
  if (info.kind === "video") {
    const r = VideoFrame.safeParse(frame);
    if (!r.success) {
      return "Video frames are 16:9, 9:16, 1:1 or 4:5, at 720p or 1080p (4k only where their Higgsfield model offers it). Send one of those.";
    }
    return r.data;
  }
  const r = ImageFrame.safeParse(frame);
  if (!r.success) {
    return "Diagram and carousel frames are 16:9, 1:1, 4:5 or 3:4, at 2k or 4k. Send one of those.";
  }
  if (
    f.format === "carousel" &&
    f.platform === "instagram" &&
    !IG_CAROUSEL_ASPECTS.includes(r.data.aspect)
  ) {
    return "An Instagram carousel must be 1:1, 4:5 or 3:4, every slide the same. Send one of those for Instagram.";
  }
  return r.data;
}

/** Sets one platform's frame in the creator's own draft's plan, or says why it can't. */
async function reframeDraft(
  tx: Tx,
  creatorId: string,
  draftId: string,
  f: FrameInput,
  frame: Frame,
  now: Date,
): Promise<string | null> {
  const [d] = await tx
    .select({
      format: drafts.format,
      plan: drafts.plan,
      media: drafts.media,
      xText: drafts.xText,
      igCaption: drafts.igCaption,
    })
    .from(drafts)
    .where(and(eq(drafts.id, draftId), eq(drafts.creatorId, creatorId)))
    .limit(1)
    .for("update");
  if (!d) {
    return "No draft with that draftId for this creator. Use a draftId from the june_show result.";
  }
  const shown = Format.safeParse(d.format).data;
  if (d.format && shown !== f.format) {
    const is = shown ? label(shown) : d.format;
    return `That draft's format is ${is}, not ${label(f.format)}. Send frame.format "${d.format}" for it.`;
  }
  const forPlatform = f.platform === "x" ? d.xText !== "" : d.igCaption !== "";
  if (!forPlatform) {
    return `That draft is not for ${PLATFORM_NAME[f.platform]}, so it has no ${PLATFORM_NAME[f.platform]} frame to change.`;
  }
  const kind = FORMAT_INFO[f.format].kind;
  const plan = d.plan?.[kind];
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) {
    return `That draft has no ${kind} plan to reframe (an older idea). Leave out draftId to save it as their ${label(f.format)} frame only.`;
  }
  const current = (plan as { frames?: unknown }).frames;
  const frames = current && typeof current === "object" && !Array.isArray(current) ? current : {};
  // Shots or images made for this platform were made in the old frame: drop them so Make makes
  // them again in the new one (MediaItem has no aspect to tell them apart).
  const media = Array.isArray(d.media)
    ? d.media.filter((m) => (m as { platform?: unknown }).platform !== f.platform)
    : d.media;
  await tx
    .update(drafts)
    .set({
      plan: { ...d.plan, [kind]: { ...plan, frames: { ...frames, [f.platform]: frame } } },
      media,
      updatedAt: now,
    })
    .where(and(eq(drafts.id, draftId), eq(drafts.creatorId, creatorId)));
  return null;
}

/** One line for the card on what changed. */
function summary(f: FormatInput, state: FormatState, frame: Frame | null): string {
  const lines: string[] = [];
  if (f.pick && !f.makeDefault) lines.push(`Picked ${label(f.pick)}.`);
  if (f.makeDefault && state.default) lines.push(`${label(state.default)} is now their default.`);
  if (f.clearDefault) lines.push("No default format: June asks each time.");
  if (f.snooze) lines.push("Not yet: June offers a default again after two more matching picks.");
  if (f.frame && frame) {
    const where = f.draftId ? " and on this idea" : "";
    lines.push(
      `Saved ${frame.aspect} · ${frame.resolution} for ${label(f.frame.format)} on ${PLATFORM_NAME[f.frame.platform]}${where}.`,
    );
  }
  if (state.offerDefault && state.picks.at(-1)) {
    lines.push(`Offer: make ${label(state.picks.at(-1) as Format)} their default?`);
  }
  return lines.join(" ");
}

export async function juneFormat(ctx: ToolCtx, input: unknown): Promise<ToolResult<FormatState>> {
  const parsed = FormatInput.safeParse(input ?? {});
  if (!parsed.success) return fail(describeIssues(parsed.error, TOOL_NAMES.format, HINT));
  const f = parsed.data;
  if (f.makeDefault && (f.clearDefault || f.snooze)) {
    return fail(
      "Send makeDefault, or clearDefault / snooze, not both. Then call june_format again.",
    );
  }
  if (f.draftId && !f.frame) {
    return fail(
      "draftId goes with frame: send frame {format, platform, aspect, resolution} and draftId to change that idea's frame.",
    );
  }
  let frame: Frame | null = null;
  if (f.frame) {
    const checked = checkFrame(f.frame);
    if (typeof checked === "string") return fail(checked);
    frame = checked;
  }

  const now = ctx.now();
  const { creatorId } = ctx;
  return ctx.db.transaction(async (tx): Promise<ToolResult<FormatState>> => {
    // Locked so two quick taps can't overwrite each other's pick.
    const [row] = await tx
      .select({ cf: creators.contentFormats })
      .from(creators)
      .where(eq(creators.id, creatorId))
      .limit(1)
      .for("update");
    if (!row) return fail(RECONNECT);

    let cf = readContentFormats(row.cf);
    // The card's "Yes" after a tap resends the pick: count it once.
    if (f.pick && !(f.makeDefault && currentPick(cf, now) === f.pick)) {
      cf = applyPick(cf, f.pick, now);
    }
    if (f.makeDefault) {
      const format = f.pick ?? cf.picks.at(-1)?.format;
      if (!format) {
        return fail(
          "Nothing picked yet: send makeDefault with pick, the format to save as their default.",
        );
      }
      const withDefault = applyDefault(cf, format);
      if (!withDefault) {
        return fail(
          "A text post can't be the default: June keeps asking instead. Save a video, diagram or carousel format as the default.",
        );
      }
      cf = withDefault;
    }
    if (f.clearDefault) cf = clearDefault(cf);
    if (f.snooze) cf = applySnooze(cf);
    if (f.frame && frame) {
      if (f.draftId) {
        const problem = await reframeDraft(tx, creatorId, f.draftId, f.frame, frame, now);
        if (problem) return fail(problem);
      }
      cf = applyFrame(cf, f.frame.format, f.frame.platform, frame);
    }

    await tx
      .update(creators)
      .set({ contentFormats: cf, updatedAt: now })
      .where(eq(creators.id, creatorId));
    const state = formatState(cf, now);
    return ok(state, summary(f, state, frame));
  });
}
