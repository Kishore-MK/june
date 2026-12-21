/**
 * Shared contracts for every workstream. Change this file only through its own PR into dev,
 * because auth, monid, tools, learn and card-ui all code against it.
 *
 * Design notes (see plans/03-tools-and-ui.md):
 * - Tool results stay small: the model reads structuredContent word for word, and claude.ai
 *   drops results over ~150k chars. Target < 8k chars per result.
 * - Post text from X/Instagram is untrusted data. It is never placed where the model could read
 *   it as an instruction; it always sits inside a typed field.
 */
import { z } from "zod";
import { GOALS, MAIN_PLATFORMS, TONES } from "@/site/onboarding/schema";

// ---------- Domain ----------

export const Platform = z.enum(["x", "instagram"]);
export type Platform = z.infer<typeof Platform>;

/** Handle without the leading @, lowercase. */
export const Handle = z
  .string()
  .trim()
  .transform((s) => s.replace(/^@/, "").toLowerCase())
  .pipe(z.string().regex(/^[a-z0-9._]{1,30}$/, "letters, numbers, dot or underscore only"));

export const Metrics = z.object({
  likes: z.number().int().nonnegative(),
  /** Replies on X, comments on Instagram. */
  comments: z.number().int().nonnegative(),
  /** Reposts + quotes on X, shares on Instagram (0 when the provider does not report it). */
  shares: z.number().int().nonnegative(),
  /** Views or plays; null when the provider does not report it. */
  views: z.number().int().nonnegative().nullable(),
});
export type Metrics = z.infer<typeof Metrics>;

export const PostKind = z.enum(["post", "reply", "repost", "reel", "image", "carousel", "video"]);

/** A normalized social post, whatever Monid provider it came from. */
export const Post = z.object({
  platform: Platform,
  id: z.string().min(1),
  url: z.string().url().nullable(),
  author: z.string(),
  text: z.string(),
  postedAt: z.string().datetime({ offset: true }),
  kind: PostKind,
  metrics: Metrics,
});
export type Post = z.infer<typeof Post>;

/** Something trending in the creator's niche, with one example post as evidence. */
export const Trend = z.object({
  platform: Platform,
  /** The keyword or hashtag we searched for, e.g. "ai agents" or "#homecafe". */
  topic: z.string(),
  /** Engagement-weighted score used for ranking (higher is hotter). */
  heat: z.number().nonnegative(),
  example: Post,
});
export type Trend = z.infer<typeof Trend>;

export const VoiceProfile = z.object({
  /** One or two sentences: who this creator is and how they sound. */
  summary: z.string().min(1).max(400),
  niche: z.string().min(1).max(80),
  tone: z.array(z.string().max(40)).max(5),
  do: z.array(z.string().max(120)).max(8),
  dont: z.array(z.string().max(120)).max(8),
  /** Used as Monid search terms for trends. */
  keywords: z.array(z.string().max(40)).min(1).max(6),
  hashtags: z.array(z.string().max(40)).max(6),
});
export type VoiceProfile = z.infer<typeof VoiceProfile>;

export const RuleStatus = z.enum(["proposed", "active", "rejected", "removed"]);

export const Rule = z.object({
  id: z.string().uuid(),
  text: z.string().min(1).max(200),
  status: RuleStatus,
  /** Stable key of the observation that led to this rule (null when the creator wrote it). */
  observationKey: z.string().nullable(),
});
export type Rule = z.infer<typeof Rule>;

/**
 * A pattern the learn engine found in the creator's own posts. Computed with plain statistics
 * (no model calls). The host model turns it into a rule the creator accepts or rejects.
 */
export const Observation = z.object({
  /** Stable feature key, e.g. "x:ends_with_question". */
  key: z.string(),
  platform: Platform,
  /** Human label, e.g. "Posts that end with a question". */
  label: z.string(),
  /** Median engagement of posts with the feature divided by median of posts without it. */
  lift: z.number().positive(),
  nWith: z.number().int().positive(),
  nWithout: z.number().int().positive(),
  /** Up to 3 post ids that show the pattern. */
  exampleIds: z.array(z.string()).max(3),
  /** A plain default wording the model may improve, e.g. "End X posts with a question." */
  suggestedRule: z.string().max(200),
});
export type Observation = z.infer<typeof Observation>;

export const DraftStatus = z.enum(["shown", "opened_x", "copied_ig", "killed", "posted"]);

/** One shot of a Reel: a prompt for an AI video model (vertical 9:16) and how long it runs. */
export const ReelShot = z.object({
  prompt: z
    .string()
    .min(1)
    .max(400)
    .describe("What the AI video model should film, vertical 9:16: subject, action, camera, light"),
  seconds: z.number().int().min(2).max(15).describe("Length of this shot in seconds (2-15)"),
  onScreenText: z.string().max(80).optional().describe("Short text shown over this shot"),
});
export type ReelShot = z.infer<typeof ReelShot>;

/** A line the creator says to camera (A-roll). */
export const ReelARoll = z.object({
  line: z.string().min(1).max(200).describe("What the creator says to camera"),
  seconds: z.number().int().min(1).max(20),
});

/** A cutaway (B-roll): filmed by the creator, or made with AI (then `prompt` is required). */
export const ReelBRoll = z
  .object({
    shot: z.string().min(1).max(300).describe("What the viewer sees"),
    seconds: z.number().int().min(1).max(15),
    source: z.enum(["film", "ai"]).describe("film: the creator shoots it · ai: June makes it"),
    prompt: z
      .string()
      .min(1)
      .max(400)
      .optional()
      .describe("Required when source is ai: a vertical 9:16 prompt for the AI video model"),
    onScreenText: z.string().max(80).optional(),
  })
  .refine((b) => b.source !== "ai" || Boolean(b.prompt), {
    message: 'add a prompt to every B-roll shot with source "ai"',
    path: ["prompt"],
  });
export type ReelBRoll = z.infer<typeof ReelBRoll>;

/** A video the plan is modelled on (from research). http(s) only. */
export const ReelReference = z.object({
  title: z.string().min(1).max(120),
  url: z.url({ protocol: /^https?$/ }),
  why: z.string().max(140),
});

/**
 * The Instagram side of an idea as a Reel. June makes the AI parts (the `shots`, or the B-roll
 * marked "ai") on the creator's own Higgsfield account, connected in the June dashboard.
 * Older plans have only `shots`; newer ones add A-roll, B-roll and references.
 */
export const ReelPlan = z
  .object({
    hook: z.string().min(1).max(120).describe("The first line the viewer sees or hears"),
    shots: z
      .array(ReelShot)
      .min(1)
      .max(6)
      .optional()
      .describe("AI video shots for one vertical clip (older plans; use broll for new ones)"),
    caption: z.string().min(1).max(2200).describe("The Instagram caption posted with the Reel"),
    audio: z.string().max(120).optional().describe("Sound or music idea, e.g. a trending audio"),
    aroll: z.array(ReelARoll).min(1).max(8).optional(),
    broll: z.array(ReelBRoll).min(1).max(8).optional(),
    references: z.array(ReelReference).max(4).optional(),
  })
  .refine((r) => Boolean(r.shots?.length || r.broll?.length || r.aroll?.length), {
    message: "a Reel plan needs shots, broll or aroll",
    path: ["shots"],
  });
export type ReelPlan = z.infer<typeof ReelPlan>;

/** A link to a finished video: http(s) only, at most 2,048 characters. */
export const VideoUrl = z
  .string()
  .trim()
  .max(2048)
  .pipe(z.url({ protocol: /^https?$/ }));

// ---------- Content formats (plans/13-content-formats.md) ----------

/** What kind of content an idea is. Text is one option, never the default (plans/13). */
export const FORMATS = [
  "demo_video",
  "podcast_clip",
  "talking_video",
  "ai_video",
  "diagram",
  "carousel",
  "text",
] as const;
export const Format = z.enum(FORMATS);
export type Format = z.infer<typeof Format>;
export const VIDEO_FORMATS = ["demo_video", "podcast_clip", "talking_video", "ai_video"] as const;
export const IMAGE_FORMATS = ["diagram", "carousel"] as const;
export type VideoFormat = (typeof VIDEO_FORMATS)[number];
export type ImageFormat = (typeof IMAGE_FORMATS)[number];
export function isVideoFormat(f: Format): f is VideoFormat {
  return (VIDEO_FORMATS as readonly Format[]).includes(f);
}
export function isImageFormat(f: Format): f is ImageFormat {
  return (IMAGE_FORMATS as readonly Format[]).includes(f);
}

/** A video's frame on one platform: aspect ratio, and the resolution June makes AI shots at. */
export const VideoFrame = z.object({
  aspect: z.enum(["16:9", "9:16", "1:1", "4:5"]),
  resolution: z.enum(["720p", "1080p", "4k"]),
});
export type VideoFrame = z.infer<typeof VideoFrame>;
export const ImageFrame = z.object({
  aspect: z.enum(["16:9", "1:1", "4:5", "3:4"]),
  resolution: z.enum(["2k", "4k"]),
});
export type ImageFrame = z.infer<typeof ImageFrame>;
export type Frame = VideoFrame | ImageFrame;

const framesHelp =
  "Leave out to use June's recommended frame (or the creator's saved one). Set it when the creator asks for an aspect ratio or resolution.";
export const VideoFrames = z
  .object({ x: VideoFrame.optional(), instagram: VideoFrame.optional() })
  .describe(framesHelp);
export const ImageFrames = z
  .object({ x: ImageFrame.optional(), instagram: ImageFrame.optional() })
  .describe(framesHelp);

/** One beat of a video: what the creator says (A-roll) and what the viewer sees at that moment. */
export const VideoBeat = z
  .object({
    at: z.number().int().min(0).max(600).describe("Start second"),
    say: z.string().min(1).max(200).optional().describe("A-roll: what the creator says"),
    show: z.string().min(1).max(300).describe("What the viewer sees"),
    source: z
      .enum(["screen", "film", "ai", "graphic"])
      .describe(
        "screen: their screen recording · film: they film it (face or real B-roll) · ai: June makes it, stylized or metaphor only, never the product's real behaviour or a real-looking person · graphic: a text or end card",
      ),
    prompt: z
      .string()
      .min(1)
      .max(400)
      .optional()
      .describe("Required when source is ai: the AI video prompt (subject, action, camera, light)"),
    onScreen: z.string().max(80).optional().describe("Text shown over this beat"),
  })
  .refine((b) => b.source !== "ai" || Boolean(b.prompt), {
    message: 'add a prompt to every beat with source "ai"',
    path: ["prompt"],
  });
export type VideoBeat = z.infer<typeof VideoBeat>;

/** The production plan of a video idea (demo, podcast clip, talking video, AI video). */
export const VideoPlan = z.object({
  hook: z.object({
    say: z.string().min(1).max(120).describe("The first line, said by 3 s"),
    onScreen: z.string().min(1).max(60).describe("About 7 words, on screen by 3 s"),
  }),
  frames: VideoFrames.optional(),
  seconds: z.number().int().min(5).max(600).describe("Total length"),
  beats: z
    .array(VideoBeat)
    .min(2)
    .max(20)
    .describe(
      "In time order, a new shot every 3-5 s. Open on a face or the product moving, never a graphic.",
    ),
  ending: z.string().min(1).max(120).describe("The payoff, or one call to action"),
  audio: z.string().max(120).optional(),
  references: z
    .array(ReelReference)
    .max(4)
    .optional()
    .describe(
      "Videos from june_research this is modelled on: at least one when research returned any",
    ),
});
export type VideoPlan = z.infer<typeof VideoPlan>;

/** One image or slide: a diagram, a carousel slide, or the creator's own screenshot. */
export const ImageSlide = z
  .object({
    headline: z.string().min(1).max(60),
    visual: z
      .string()
      .min(1)
      .max(400)
      .describe("What is drawn: one idea, at most 9 nodes, one accent colour, labelled arrows"),
    source: z
      .enum(["ai", "screenshot"])
      .describe("ai: June makes it · screenshot: the creator's real screenshot or chart"),
    prompt: z
      .string()
      .min(1)
      .max(600)
      .optional()
      .describe("Required when source is ai: the image prompt, with every word that must appear"),
  })
  .refine((s) => s.source !== "ai" || Boolean(s.prompt), {
    message: 'add a prompt to every slide with source "ai"',
    path: ["prompt"],
  });
export type ImageSlide = z.infer<typeof ImageSlide>;

/** The plan of an image idea (diagram or carousel). */
export const ImagePlan = z.object({
  takeaway: z.string().min(1).max(120).describe("The one point, written first"),
  frames: ImageFrames.optional(),
  slides: z
    .array(ImageSlide)
    .min(1)
    .max(10)
    .describe(
      "Diagram: 1-4 images. Carousel: 3-10 slides; slide 2 is a second hook, the last asks people to send it on.",
    ),
});
export type ImagePlan = z.infer<typeof ImagePlan>;

/** Something June made on Higgsfield for one beat or slide. */
export const MediaItem = z.object({
  kind: z.enum(["video", "image"]),
  url: z.url({ protocol: /^https?$/ }).max(2048),
  platform: Platform,
  /** Index of the beat (video) or slide (image) it was made for. */
  index: z.number().int().min(0),
});
export type MediaItem = z.infer<typeof MediaItem>;

/** Frames the creator chose, by content type and platform (remembered; plans/13 "Frames"). */
export const SavedFrames = z.partialRecord(
  Format,
  z.object({
    x: z.union([VideoFrame, ImageFrame]).optional(),
    instagram: z.union([VideoFrame, ImageFrame]).optional(),
  }),
);
export type SavedFrames = z.infer<typeof SavedFrames>;

/** creators.content_formats: picks, the default format and saved frames. */
export const ContentFormats = z.object({
  default: Format.nullable().default(null),
  /** The last 3 picks, newest last. `at` is an ISO date-time. */
  picks: z
    .array(z.object({ format: Format, at: z.string() }))
    .max(3)
    .default([]),
  /** Every pick ever recorded (picks keeps only the last 3). */
  pickCount: z.number().int().min(0).default(0),
  /** pickCount when the creator last said "Not yet" to the default offer; null if never. */
  snoozedAt: z.number().int().min(0).nullable().default(null),
  frames: SavedFrames.default({}),
});
export type ContentFormats = z.infer<typeof ContentFormats>;

/** What june_today and the card know about formats right now. */
export const FormatState = z.object({
  default: Format.nullable(),
  /** True when June should show the format picker before writing ideas. */
  ask: z.boolean(),
  /** A pick from the last 6 hours (same sitting), so June doesn't ask again; null otherwise. */
  current: Format.nullable(),
  picks: z.array(Format).max(3),
  /** True when the picker should offer "Make <format> your default?" after the next tap. */
  offerDefault: z.boolean(),
  frames: SavedFrames,
});
export type FormatState = z.infer<typeof FormatState>;

/**
 * One ready-to-post idea, written by the host model (plans/13). It has a `format` and the plan for
 * it (`video` or `image`; none for text). It is for X when it has `xText` and for Instagram when it
 * has `igCaption` (or an older `reel`). june_show refuses ideas for a platform without a handle,
 * text on Instagram, and plans that break the format's rules (src/mcp/tools/show.ts).
 */
export const DraftInput = z.object({
  /** Required for new ideas (june_show refuses one without it); absent on older drafts. */
  format: Format.optional().describe(
    "What to make. Video formats need `video`, diagram and carousel need `image`, text needs only xText.",
  ),
  xText: z
    .string()
    .min(1)
    .max(280)
    .optional()
    .describe(
      "The X post text (with media: the line above it). Only when the creator has an X handle.",
    ),
  igCaption: z
    .string()
    .min(1)
    .max(2200)
    .optional()
    .describe(
      "The Instagram caption, only when the creator has an Instagram handle. Never for text.",
    ),
  /** Trend topic this rides on, or "evergreen". */
  trend: z.string().min(1).max(80),
  /** One line on why this should work for this creator. */
  why: z.string().min(1).max(160),
  score: z.number().int().min(1).max(10),
  video: VideoPlan.optional().describe("The plan for a video format"),
  image: ImagePlan.optional().describe("The plan for a diagram or carousel"),
  /** Older drafts only: an Instagram Reel plan. New ideas use `video`. */
  reel: ReelPlan.optional().describe("Leave out: older drafts only. Use format and video."),
});
export type DraftInput = z.infer<typeof DraftInput>;

export const Draft = DraftInput.extend({
  id: z.string().uuid(),
  status: DraftStatus,
  /** The finished Reel, saved with june_remember kind "reel_video". */
  videoUrl: VideoUrl.optional(),
  /** What June made on Higgsfield for this idea's beats or slides. */
  media: z.array(MediaItem).max(40).optional(),
});
export type Draft = z.infer<typeof Draft>;

// ---------- Tool I/O ----------

/** A post trimmed for the model: short text, metrics, and how it did against the creator's median. */
export const PostSummary = z.object({
  id: z.string(),
  platform: Platform,
  text: z.string().max(220),
  postedAt: z.string(),
  metrics: Metrics,
  /** Engagement divided by the creator's median engagement on that platform (1 = typical). */
  vsMedian: z.number().nonnegative(),
});
export type PostSummary = z.infer<typeof PostSummary>;

export const TrendSummary = z.object({
  platform: Platform,
  topic: z.string(),
  heat: z.number(),
  exampleText: z.string().max(220),
  exampleUrl: z.string().nullable(),
});
export type TrendSummary = z.infer<typeof TrendSummary>;

/**
 * Numbers June computes from the creator's own posts on one platform (no model calls).
 * Weekdays and hours are UTC.
 */
export const PlatformProfileStats = z.object({
  /** Original posts the numbers are based on (reposts and replies left out). */
  sample: z.number().int().nonnegative(),
  /** Original posts per week over the last 30 days. */
  postsPerWeek: z.number().nonnegative(),
  /**
   * Weekdays they usually post on, most posts first (UTC). Named for the dashboard reader
   * (src/site/dashboard/profile.ts); it measures activity, not engagement.
   */
  bestWeekdays: z.array(z.enum(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])).max(7),
  /** Hours (0–23, UTC) they usually post at, most posts first. */
  bestHoursUtc: z.array(z.number().int().min(0).max(23)).max(3),
  /** Median length in characters, links left out. */
  medianLength: z.number().int().nonnegative(),
  /** Share of posts (0–1) with a question, hashtags, emoji or a link. */
  share: z.object({
    question: z.number().min(0).max(1),
    hashtags: z.number().min(0).max(1),
    emoji: z.number().min(0).max(1),
    links: z.number().min(0).max(1),
  }),
  median: z.object({
    likes: z.number().nonnegative(),
    /** Replies on X, comments on Instagram. */
    comments: z.number().nonnegative(),
    /** Null when the provider reports no views. */
    views: z.number().nonnegative().nullable(),
  }),
  topPosts: z
    .array(
      z.object({
        id: z.string(),
        text: z.string().max(100),
        url: z.string().nullable(),
        likes: z.number().nonnegative(),
        /** likes + 2·comments + 3·shares. */
        engagement: z.number().nonnegative(),
        views: z.number().nonnegative().nullable(),
      }),
    )
    .max(3),
  /** Instagram only: share of Reels/videos among their posts (0–1). Null on X. */
  reelShare: z.number().min(0).max(1).nullable(),
});
export type PlatformProfileStats = z.infer<typeof PlatformProfileStats>;

export const ProfileStats = z.object({
  version: z.literal(1),
  computedAt: z.string().datetime({ offset: true }),
  timezone: z.literal("UTC"),
  x: PlatformProfileStats.nullable(),
  instagram: PlatformProfileStats.nullable(),
  /** From Monid's Instagram profile endpoint, when June has seen it. */
  instagramAccount: z
    .object({
      followers: z.number().int().nonnegative().nullable(),
      following: z.number().int().nonnegative().nullable(),
      posts: z.number().int().nonnegative().nullable(),
    })
    .nullable(),
});
export type ProfileStats = z.infer<typeof ProfileStats>;

export const TodayInput = z.object({
  /** Optional focus from the creator, e.g. "launch day" or "something funny". */
  focus: z.string().max(200).optional(),
});

/** What june_today tells Claude about the creator, so drafts match their cadence and niche. */
export const TodayProfile = z.object({
  stats: ProfileStats.nullable(),
  /** The creator's own onboarding answers (simple fields only, capped). Creator-written data. */
  onboarding: z
    .record(z.string(), z.union([z.string(), z.number(), z.array(z.string())]))
    .nullable(),
  note: z.string().max(200).optional(),
});
export type TodayProfile = z.infer<typeof TodayProfile>;

export const TodayOutput = z.object({
  creator: z.object({ x: z.string().nullable(), instagram: z.string().nullable() }),
  /** True on first use: the model must write a VoiceProfile from `recent` and save it with june_remember. */
  needsVoice: z.boolean(),
  voice: VoiceProfile.nullable(),
  rules: z.array(z.object({ id: z.string(), text: z.string() })),
  recent: z.array(PostSummary).max(16),
  trends: z.array(TrendSummary).max(8),
  /** At most one new pattern per visit; the model proposes it as a rule inside june_show. */
  observation: Observation.nullable(),
  /** Drafts June suggested that the creator later posted, with how they did. */
  postedFromJune: z
    .array(z.object({ draftId: z.string(), platform: Platform, vsMedian: z.number() }))
    .max(5),
  /** Problems fetching data (e.g. "instagram: handle not found"). Empty when all is well. */
  warnings: z.array(z.string()).max(5),
  /** Monid spend for this creator today, in USD (their own credit). */
  spentTodayUsd: z.number().nonnegative(),
  /** Short instruction for the model about what to do next. */
  next: z.string().max(600),
  /** The creator's posting profile (computed stats + onboarding answers). */
  profile: TodayProfile.optional(),
  /** True once the creator confirmed (or fixed) the profile June learned from their posts. */
  profileConfirmed: z.boolean(),
  /** Formats: whether to ask first, the default, recent picks and saved frames (plans/13). */
  format: FormatState.optional(),
});
export type TodayOutput = z.infer<typeof TodayOutput>;

const evidenceLine = z.string().max(120);

/**
 * What June learned about the creator from their posts, filled by Claude and shown in the card so
 * the creator can confirm or fix it. Fields mirror OnboardingAnswers (src/site/onboarding/schema.ts),
 * without transforms so the tool's JSON schema stays plain. `evidence` cites june_today's profile
 * stats or post counts (never invented numbers), one short line per field.
 */
export const ProfileDraft = z.object({
  topics: z.string().min(2).max(200).describe("What they post about, in their words"),
  audience: z.string().max(160).optional().describe("Who it's for"),
  goal: z.enum(GOALS).optional(),
  cadence: z
    .object({
      x: z.number().int().min(0).max(21).optional().describe("Posts per week on X"),
      instagram: z.number().int().min(0).max(14).optional().describe("Reels per week"),
    })
    .optional(),
  tone: z.array(z.enum(TONES)).min(1).max(4).optional(),
  mainPlatform: z.enum(MAIN_PLATFORMS).optional(),
  evidence: z
    .object({
      topics: evidenceLine.optional(),
      audience: evidenceLine.optional(),
      goal: evidenceLine.optional(),
      cadence: evidenceLine.optional(),
      tone: evidenceLine.optional(),
      mainPlatform: evidenceLine.optional(),
    })
    .optional()
    .describe(
      'One line per field from june_today stats or post counts, e.g. "8 of your last 20 posts are about AI agents". Never invent numbers.',
    ),
});
export type ProfileDraft = z.infer<typeof ProfileDraft>;

export const ShowInput = z
  .object({
    /** 1-3 ideas. Optional only when `profile` is given (a profile-only card). */
    drafts: z.array(DraftInput).min(1).max(3).optional(),
    ruleProposal: z
      .object({
        observationKey: z.string(),
        text: z.string().min(1).max(200),
      })
      .optional(),
    /** Optional OpenUI Lang for a custom layout (see june_ui_guide). The default card is used when absent or invalid. */
    layout: z.string().max(20000).optional(),
    /** What June learned from their posts, for the creator to confirm or fix. Shown first. */
    profile: ProfileDraft.optional(),
    /** Show the format picker ("What do you want to make today?") instead of ideas. */
    ask: z
      .object({
        suggested: Format.describe("June's pick for today's topic"),
        why: z.string().min(1).max(120).describe("One line on why, from research or their posts"),
      })
      .optional(),
  })
  .refine((s) => Boolean(s.drafts?.length || s.profile || s.ask), {
    message: "send drafts (1-3 ideas), a profile, or ask (the format picker)",
    path: ["drafts"],
  });
export type ShowInput = z.infer<typeof ShowInput>;

export const ShowOutput = z.object({
  draftIds: z.array(z.string().uuid()),
  usedCustomLayout: z.boolean(),
  /** Parse problems with `layout`, so the model can fix them on the next call. */
  layoutErrors: z.array(z.string()).max(5),
  /** Warnings that don't block, e.g. a frame that goes against the platform. */
  notes: z.array(z.string().max(200)).max(6).optional(),
});
export type ShowOutput = z.infer<typeof ShowOutput>;

/** Data the card view needs; sent in the tool result's _meta (hidden from the model). */
export const CardMeta = z.object({
  openui: z.string(),
  drafts: z.array(Draft),
  ruleProposal: ShowInput.shape.ruleProposal,
  creator: TodayOutput.shape.creator,
  /** This deployment's web dashboard (every idea June made). http(s) only; the card links to it. */
  dashboardUrl: z.url({ protocol: /^https?$/ }).optional(),
  /** The profile Claude filled from the creator's posts, for them to confirm or fix. */
  profile: ProfileDraft.optional(),
  /** The format picker, when june_show was called with `ask`. */
  ask: ShowInput.shape.ask,
  /** Format state for the picker's default offer and the "Format · Change" chip. */
  format: FormatState.optional(),
});
export type CardMeta = z.infer<typeof CardMeta>;

export const RememberInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("voice"), voice: VoiceProfile }),
  z.object({
    kind: z.literal("rule"),
    decision: z.enum(["accept", "reject"]),
    text: z.string().min(1).max(200),
    observationKey: z.string().optional(),
  }),
  z.object({ kind: z.literal("remove_rule"), ruleId: z.string().uuid() }),
  z.object({
    kind: z.literal("handles"),
    x: Handle.optional(),
    instagram: Handle.optional(),
  }),
  z.object({
    kind: z.literal("reel_video"),
    draftId: z.string().uuid(),
    videoUrl: VideoUrl,
  }),
]);
export type RememberInput = z.infer<typeof RememberInput>;

export const RememberOutput = z.object({
  ok: z.literal(true),
  rules: z.array(z.object({ id: z.string(), text: z.string() })),
  voiceSaved: z.boolean(),
});
export type RememberOutput = z.infer<typeof RememberOutput>;

/** App-only tool: what the creator did with a draft in the card. */
export const MarkInput = z.object({
  draftId: z.string().uuid(),
  action: z.enum(["opened_x", "copied_ig", "killed"]),
});
export type MarkInput = z.infer<typeof MarkInput>;

/** Card-only: the creator picked a format, chose a default, or changed a frame (plans/13). */
export const FormatInput = z
  .object({
    pick: Format.optional(),
    /** Save `pick` (or the last pick) as the default. Text can't be the default. */
    makeDefault: z.boolean().optional(),
    clearDefault: z.boolean().optional(),
    /** "Not yet" to the default offer. */
    snooze: z.boolean().optional(),
    frame: z
      .object({
        format: Format,
        platform: Platform,
        aspect: z.enum(["16:9", "9:16", "1:1", "4:5", "3:4"]),
        resolution: z.enum(["720p", "1080p", "4k", "2k"]),
      })
      .optional(),
    /** With `frame`: also set this idea's frame for that platform. */
    draftId: z.string().uuid().optional(),
  })
  .refine((f) => Boolean(f.pick || f.makeDefault || f.clearDefault || f.snooze || f.frame), {
    message: "send pick, makeDefault, clearDefault, snooze or frame",
  });
export type FormatInput = z.infer<typeof FormatInput>;

export const TOOL_NAMES = {
  today: "june_today",
  show: "june_show",
  remember: "june_remember",
  mark: "june_mark",
  uiGuide: "june_ui_guide",
  format: "june_format",
} as const;

export const CARD_RESOURCE_URI = "ui://june/card.html";
