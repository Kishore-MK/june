/**
 * Format picks, the default offer and saved frames (plans/13 "What counts as a pick and as a
 * visit"). Pure: callers read creators.content_formats, apply one of these, and write it back.
 */
import {
  ContentFormats,
  type Format,
  type FormatState,
  type Frame,
  type Platform,
} from "@/core/contracts";

/** A pick within this long counts as the same sitting: June doesn't ask again. */
export const SITTING_MS = 6 * 60 * 60 * 1000;
/** After "Not yet", June offers the default again only after this many more picks. */
export const SNOOZE_PICKS = 2;

const EMPTY: ContentFormats = ContentFormats.parse({});

/** creators.content_formats as stored (jsonb, maybe null or older); never throws. */
export function readContentFormats(raw: unknown): ContentFormats {
  return ContentFormats.safeParse(raw ?? {}).data ?? EMPTY;
}

/** The last pick if it was made within SITTING_MS of `now`, else null. */
export function currentPick(cf: ContentFormats, now: Date): Format | null {
  const last = cf.picks.at(-1);
  if (!last) return null;
  const at = Date.parse(last.at);
  return Number.isFinite(at) && now.getTime() - at < SITTING_MS ? last.format : null;
}

/**
 * Offer "Make <format> your default?" when there is no default, the last two picks are the same
 * format, that format is not text, and the creator hasn't said "Not yet" in the last SNOOZE_PICKS picks.
 */
export function shouldOffer(cf: ContentFormats): boolean {
  if (cf.default) return false;
  const [a, b] = cf.picks.slice(-2);
  if (!a || !b || a.format !== b.format || a.format === "text") return false;
  return cf.snoozedAt === null || cf.pickCount - cf.snoozedAt >= SNOOZE_PICKS;
}

export function formatState(cf: ContentFormats, now: Date): FormatState {
  const current = currentPick(cf, now);
  return {
    default: cf.default,
    ask: cf.default === null && current === null,
    current,
    picks: cf.picks.map((p) => p.format),
    offerDefault: shouldOffer(cf),
    frames: cf.frames,
  };
}

export function applyPick(cf: ContentFormats, format: Format, now: Date): ContentFormats {
  return {
    ...cf,
    picks: [...cf.picks, { format, at: now.toISOString() }].slice(-3),
    pickCount: cf.pickCount + 1,
  };
}

/** Save a default. Text is never a default (plans/13), so it returns null for text. */
export function applyDefault(cf: ContentFormats, format: Format): ContentFormats | null {
  if (format === "text") return null;
  return { ...cf, default: format };
}

export function clearDefault(cf: ContentFormats): ContentFormats {
  return { ...cf, default: null };
}

export function applySnooze(cf: ContentFormats): ContentFormats {
  return { ...cf, snoozedAt: cf.pickCount };
}

export function applyFrame(
  cf: ContentFormats,
  format: Format,
  platform: Platform,
  frame: Frame,
): ContentFormats {
  return {
    ...cf,
    frames: { ...cf.frames, [format]: { ...cf.frames[format], [platform]: frame } },
  };
}
