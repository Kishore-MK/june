/**
 * I/O of the card-only Reel tools (june_make_reel, june_reel_status). Zod only, so the card can
 * import it without pulling in the database or the MCP client.
 */
import { z } from "zod";
import { MediaItem, Platform, VideoUrl } from "@/core/contracts";

export const REEL_TOOL_NAMES = { make: "june_make_reel", status: "june_reel_status" } as const;

export const MakeReelInput = z.object({
  draftId: z.string().uuid().describe("The draft whose Reel plan to make"),
  confirm: z
    .boolean()
    .describe("false: only ask Higgsfield for the credit cost · true: start making the video"),
});
export type MakeReelInput = z.infer<typeof MakeReelInput>;

export const ReelStatusInput = z.object({
  draftId: z.string().uuid().describe("The draft whose Reel is being made"),
});

export const ReelJobOutput = z.object({
  draftId: z.string().uuid(),
  /** estimate: cost only · queued/running: being made · done: videoUrl set · needs_connect: connect first. */
  state: z.enum(["estimate", "queued", "running", "done", "failed", "needs_connect"]),
  /** Higgsfield credits for this video, when Higgsfield said. */
  credits: z.number().nonnegative().nullable(),
  /** Video length June asks for (sum of the shots, clamped to what the model takes). */
  seconds: z.number().int().nonnegative().nullable(),
  /** How many clips June makes (or made) for this Reel. */
  clips: z.number().int().nonnegative().nullable().optional(),
  videoUrl: VideoUrl.optional(),
  /** Every finished clip, in plan order (the first is also saved as the draft's videoUrl). */
  videoUrls: z.array(VideoUrl).max(12).optional(),
  /** Short reason when state is failed. */
  reason: z.string().max(200).optional(),
  needsConnect: z.literal("higgsfield").optional(),
  /** Where to connect: the June dashboard. */
  url: z.url({ protocol: /^https?$/ }).optional(),
});
export type ReelJobOutput = z.infer<typeof ReelJobOutput>;

/** Whether a plan has anything for Higgsfield to make (AI B-roll, or the older shots). */
export function reelHasAiVideo(reel: { shots?: unknown[]; broll?: { source: string }[] }): boolean {
  if (reel.broll?.length) return reel.broll.some((b) => b.source === "ai");
  return Boolean(reel.shots?.length);
}

// ---------- june_make: video beats and image slides (plans/13) ----------

export const MAKE_TOOL_NAMES = { make: "june_make", status: "june_make_status" } as const;

export const MakeInput = z.object({
  draftId: z.string().uuid().describe("The idea whose AI shots or images to make"),
  platform: Platform.describe("Which platform's frame to make them in (aspect ratio, resolution)"),
  confirm: z
    .boolean()
    .describe("false: only ask Higgsfield for the credit cost · true: start making"),
});
export type MakeInput = z.infer<typeof MakeInput>;

export const MakeStatusInput = z.object({
  draftId: z.string().uuid(),
  platform: Platform,
});
export type MakeStatusInput = z.infer<typeof MakeStatusInput>;

/** june_make / june_make_status result: the Reel job fields plus what was made. */
export const MakeJobOutput = ReelJobOutput.extend({
  platform: Platform,
  kind: z.enum(["video", "image"]),
  /** How many images June makes (or made); null for video. */
  images: z.number().int().nonnegative().nullable().optional(),
  /** Everything made so far for this idea on this platform. */
  media: z.array(MediaItem).max(40).optional(),
});
export type MakeJobOutput = z.infer<typeof MakeJobOutput>;
