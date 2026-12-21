/**
 * The content formats June offers and the frame it recommends for each platform (plans/13,
 * research in plans/research/content-formats.md). Pure data and functions: the card imports it.
 */
import {
  FORMATS,
  type Format,
  type Frame,
  type ImageFrame,
  type Platform,
  type SavedFrames,
  type VideoFrame,
} from "@/core/contracts";

export interface FormatInfo {
  label: string;
  /** One line for the picker, e.g. "16:9 · about 80 s". */
  spec: string;
  kind: "video" | "image" | "text";
  /** Platforms this format can be posted on. */
  platforms: Readonly<Record<Platform, boolean>>;
  /** Video length in seconds: the target range and the shortest June accepts. */
  seconds?: { min: number; target: readonly [number, number] };
  /** Image count: a diagram has 1-4 images, a carousel 3-10 slides. */
  slides?: { min: number; max: number };
  /** June's recommended frame per platform (R§1-R§3, R§8). AI shots default to 720p, images 2k. */
  recommended: Partial<Record<Platform, Frame>>;
  /** Shown under the Instagram frame, e.g. how to recut a 16:9 demo. */
  instagramNote?: string;
}

const v = (aspect: VideoFrame["aspect"]): VideoFrame => ({ aspect, resolution: "720p" });
const img = (aspect: ImageFrame["aspect"]): ImageFrame => ({ aspect, resolution: "2k" });

export const FORMAT_INFO: Readonly<Record<Format, FormatInfo>> = {
  demo_video: {
    label: "Demo video",
    spec: "16:9 · about 80 s",
    kind: "video",
    platforms: { x: true, instagram: true },
    seconds: { min: 10, target: [45, 100] },
    recommended: { x: v("16:9"), instagram: v("9:16") },
    instagramNote: "Recut to 9:16 for Reels: screen on top, your face or captions below.",
  },
  podcast_clip: {
    label: "Podcast clip",
    spec: "16:9 · 20–90 s",
    kind: "video",
    platforms: { x: true, instagram: true },
    seconds: { min: 10, target: [20, 90] },
    recommended: { x: v("16:9"), instagram: v("9:16") },
    instagramNote: "Stack the speakers, or crop to whoever is talking.",
  },
  talking_video: {
    label: "Talking video",
    spec: "9:16 · 15–60 s",
    kind: "video",
    platforms: { x: true, instagram: true },
    seconds: { min: 10, target: [15, 60] },
    recommended: { x: v("9:16"), instagram: v("9:16") },
  },
  ai_video: {
    label: "AI video",
    spec: "9:16 · 5–30 s",
    kind: "video",
    platforms: { x: true, instagram: true },
    seconds: { min: 5, target: [5, 30] },
    recommended: { x: v("9:16"), instagram: v("9:16") },
  },
  diagram: {
    label: "Diagram",
    spec: "1–4 images",
    kind: "image",
    platforms: { x: true, instagram: true },
    slides: { min: 1, max: 4 },
    recommended: { x: img("16:9"), instagram: img("4:5") },
  },
  carousel: {
    label: "Carousel",
    spec: "3–10 slides",
    kind: "image",
    platforms: { x: true, instagram: true },
    slides: { min: 3, max: 10 },
    recommended: { x: img("4:5"), instagram: img("4:5") },
  },
  text: {
    label: "Text post",
    spec: "X only",
    kind: "text",
    platforms: { x: true, instagram: false },
    recommended: {},
  },
};

/** Hard platform caps on video length (R§2): X free accounts 140 s; Instagram recommends ≤ 180 s. */
export const MAX_VIDEO_SECONDS: Readonly<Record<Platform, number>> = { x: 140, instagram: 180 };

/** Formats the creator can post given their handles (text needs X). */
export function formatsFor(handles: Readonly<Record<Platform, boolean>>): Format[] {
  return FORMATS.filter((f) => {
    const p = FORMAT_INFO[f].platforms;
    return (handles.x && p.x) || (handles.instagram && p.instagram);
  });
}

/** June's fallback pick when Claude passes none: a demo video with X, a talking video without. */
export function fallbackPick(handles: Readonly<Record<Platform, boolean>>): Format {
  return handles.x ? "demo_video" : "talking_video";
}

/**
 * The frame to use for one format on one platform: what the idea asked for, else the creator's
 * saved frame for that format, else June's recommendation. Null for text.
 */
export function frameFor(
  format: Format,
  platform: Platform,
  asked: Partial<Record<Platform, Frame>> | undefined,
  saved: SavedFrames | undefined,
): Frame | null {
  return (
    asked?.[platform] ??
    saved?.[format]?.[platform] ??
    FORMAT_INFO[format].recommended[platform] ??
    null
  );
}
