/**
 * Onboarding answers: what June knows about a creator before it has seen a single post.
 * Stored in creators.onboarding (jsonb). Asked once on Finish setup and editable in Settings.
 * Plain data, never instructions: Claude reads it as typed fields.
 */
import { z } from "zod";

export const GOALS = ["grow", "sell", "community", "brand"] as const;
export const TONES = [
  "funny",
  "honest",
  "educational",
  "bold",
  "calm",
  "nerdy",
  "warm",
  "spicy",
] as const;
export const MAIN_PLATFORMS = ["x", "instagram", "both"] as const;

/** Tap choices shown on the form (posts or Reels per week). The schema accepts any value in range. */
export const X_CADENCE = [0, 3, 7, 14, 21] as const;
export const IG_CADENCE = [0, 1, 3, 5, 7, 14] as const;

export const GOAL_LABEL: Record<(typeof GOALS)[number], string> = {
  grow: "Grow my audience",
  sell: "Sell something",
  community: "Build a community",
  brand: "Build my name",
};

export const TONE_LABEL: Record<(typeof TONES)[number], string> = {
  funny: "Funny",
  honest: "Honest",
  educational: "Educational",
  bold: "Bold",
  calm: "Calm",
  nerdy: "Nerdy",
  warm: "Warm",
  spicy: "Spicy",
};

export const PLATFORM_LABEL: Record<(typeof MAIN_PLATFORMS)[number], string> = {
  x: "X",
  instagram: "Instagram",
  both: "Both",
};

const oneLine = (min: number, max: number) =>
  z
    .string()
    .transform((s) => s.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(min).max(max));

export const OnboardingAnswers = z.object({
  /** What they post about, in their words. */
  topics: oneLine(2, 200),
  /** Who it's for. Optional: empty string means "not said". */
  audience: oneLine(0, 160),
  goal: z.enum(GOALS),
  cadence: z.object({
    /** Posts per week on X they want to keep up. */
    x: z.number().int().min(0).max(21),
    /** Reels per week on Instagram. */
    instagram: z.number().int().min(0).max(14),
  }),
  tone: z
    .array(z.enum(TONES))
    .min(1)
    .max(4)
    .transform((t) => [...new Set(t)]),
  mainPlatform: z.enum(MAIN_PLATFORMS),
  /** "I'm just starting / no posts yet": June has nothing to learn from, so it leans on these answers. */
  startingFresh: z.boolean(),
});
export type OnboardingAnswers = z.infer<typeof OnboardingAnswers>;

/** The stored answers when complete, else null. Never throws on old or partial rows. */
export function readOnboarding(raw: unknown): OnboardingAnswers | null {
  const parsed = OnboardingAnswers.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** True when the creator ticked "I'm starting fresh" (also stored before the other answers exist). */
export function isStartingFresh(raw: unknown): boolean {
  return (
    typeof raw === "object" &&
    raw !== null &&
    (raw as { startingFresh?: unknown }).startingFresh === true
  );
}

export type OnboardingError = "topics" | "audience" | "goal" | "cadence" | "tone" | "platform";

/** Field names on the Finish setup / Settings form. */
export const FIELD = {
  topics: "topics",
  audience: "audience",
  goal: "goal",
  cadenceX: "cadence_x",
  cadenceIg: "cadence_ig",
  tone: "tone",
  mainPlatform: "main_platform",
  startingFresh: "starting_fresh",
} as const;

function int(raw: string | null): number {
  if (raw === null || !/^\d{1,2}$/.test(raw.trim())) return Number.NaN;
  return Number(raw.trim());
}

/** Reads the form. Errors name the first field to fix, in the order they appear on screen. */
export function parseOnboardingForm(
  body: URLSearchParams,
): { ok: true; value: OnboardingAnswers } | { ok: false; errors: OnboardingError[] } {
  const candidate = {
    topics: body.get(FIELD.topics) ?? "",
    audience: body.get(FIELD.audience) ?? "",
    goal: body.get(FIELD.goal) ?? "",
    cadence: { x: int(body.get(FIELD.cadenceX)), instagram: int(body.get(FIELD.cadenceIg)) },
    tone: body.getAll(FIELD.tone),
    mainPlatform: body.get(FIELD.mainPlatform) ?? "",
    startingFresh: body.get(FIELD.startingFresh) === "on",
  };
  const parsed = OnboardingAnswers.safeParse(candidate);
  if (parsed.success) return { ok: true, value: parsed.data };
  const order: OnboardingError[] = ["topics", "audience", "goal", "cadence", "tone", "platform"];
  const bad = new Set<OnboardingError>();
  for (const issue of parsed.error.issues) {
    const head = String(issue.path[0] ?? "");
    bad.add(head === "mainPlatform" ? "platform" : (head as OnboardingError));
  }
  return { ok: false, errors: order.filter((e) => bad.has(e)) };
}

export const ONBOARDING_MESSAGES: Record<OnboardingError, string> = {
  topics: "Tell June what you post about (a few words is enough).",
  audience: "Keep who it's for under 160 characters.",
  goal: "Pick what you want most.",
  cadence: "Pick how often you want to post.",
  tone: "Pick 1 to 4 words for how you sound.",
  platform: "Pick where you post most.",
};

/** A short sentence for each answer, for the dashboard. */
export function cadenceLine(c: OnboardingAnswers["cadence"]): string {
  const parts: string[] = [];
  if (c.x > 0) parts.push(`${c.x} ${c.x === 1 ? "post" : "posts"} on X`);
  if (c.instagram > 0) parts.push(`${c.instagram} ${c.instagram === 1 ? "Reel" : "Reels"}`);
  return parts.length > 0 ? `${parts.join(" and ")} a week` : "No set rhythm yet";
}
