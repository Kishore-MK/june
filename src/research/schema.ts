/**
 * june_research I/O. Kept here (not in src/core/contracts.ts) so the research workstream owns it.
 * Every string that comes from the web is typed and length-capped: it is data, never instructions.
 */
import { z } from "zod";

export const RESEARCH_TOOL_NAME = "june_research";

export const ResearchKind = z.enum(["launch", "niche"]);
export type ResearchKind = z.infer<typeof ResearchKind>;

export const ResearchPlatform = z.enum(["instagram", "x", "youtube", "any"]);
export type ResearchPlatform = z.infer<typeof ResearchPlatform>;

export const ResearchInput = z.object({
  kind: ResearchKind.describe(
    '"launch" = a product launch or demo video; "niche" = a short-form video for the creator\'s topic.',
  ),
  topic: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .describe('The product or niche, e.g. "AI note-taking app" or "home espresso".'),
  platform: ResearchPlatform.optional().describe(
    "Where the video will be posted. Defaults to any.",
  ),
});
export type ResearchInput = z.infer<typeof ResearchInput>;

export const RefPlatform = z.enum(["youtube", "tiktok", "x", "instagram"]);
export type RefPlatform = z.infer<typeof RefPlatform>;

/** Caps for untrusted text fields. */
export const CAPS = { title: 120, channel: 60, hook: 180, word: 24 } as const;

export const Reference = z.object({
  /** Stable id for citing this reference in a plan, e.g. "r1". */
  ref: z.string().max(4),
  title: z.string().max(CAPS.title),
  url: z.string().url().max(300),
  platform: RefPlatform,
  views: z.number().int().nonnegative().optional(),
  likes: z.number().int().nonnegative().optional(),
  postedAt: z.string().max(40).optional(),
  durationSec: z.number().nonnegative().optional(),
  channel: z.string().max(CAPS.channel).optional(),
  /** First ~25 words of the transcript (YouTube) or caption (TikTok, X). Untrusted. */
  hook: z.string().max(CAPS.hook).optional(),
  hookSource: z.enum(["transcript", "caption"]).optional(),
});
export type Reference = z.infer<typeof Reference>;

export const OpenerStyle = z.enum(["question", "number", "you", "reveal", "story", "statement"]);
export type OpenerStyle = z.infer<typeof OpenerStyle>;

export const Patterns = z.object({
  /** How many deduped videos the patterns were computed from (more than the references kept). */
  sample: z.number().int().nonnegative(),
  medianDurationSec: z.number().nonnegative().nullable(),
  /** Share (0–1) of videos with a known length that run under 60 s. */
  shareUnder60s: z.number().min(0).max(1).nullable(),
  medianViews: z.number().nonnegative().nullable(),
  /** Frequent words in titles and hooks, topic words and stopwords removed. */
  commonWords: z.array(z.string().max(CAPS.word)).max(8),
  /** How the hooks open (first ~3 seconds), most common first. */
  openers: z.array(z.object({ style: OpenerStyle, count: z.number().int().positive() })).max(6),
});
export type Patterns = z.infer<typeof Patterns>;

export const ResearchOutput = z.object({
  /** Set only when the creator has not connected Monid to June yet. */
  needsConnect: z.literal("monid").optional(),
  url: z.string().optional(),
  message: z.string().max(300).optional(),
  kind: ResearchKind.optional(),
  topic: z.string().max(120).optional(),
  platform: ResearchPlatform.optional(),
  references: z.array(Reference).max(6).optional(),
  patterns: Patterns.optional(),
  /** Fixed instructions for turning the research into an A-roll/B-roll plan. */
  guide: z.string().optional(),
  warnings: z.array(z.string().max(200)).max(6).optional(),
  costUsd: z.number().nonnegative().optional(),
  cached: z.boolean().optional(),
});
export type ResearchOutput = z.infer<typeof ResearchOutput>;
