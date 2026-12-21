/**
 * Onboarding answers: optional hints for creators June can't learn from yet ("I'm just starting").
 * June learns everyone else from their posts, so every field is optional and nothing blocks setup.
 * Stored in creators.onboarding (jsonb). Shown on Finish setup only for starting-fresh creators.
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

/** Empty form values ("" or an unparsed number) mean "not said". */
const blank = (v: unknown) =>
  v === "" || v === null || (typeof v === "number" && Number.isNaN(v)) ? undefined : v;

export const OnboardingAnswers = z.object({
  /** What they post about, in their words. Empty string means "not said". */
  topics: oneLine(0, 200).default(""),
  /** Who it's for. Empty string means "not said". */
  audience: oneLine(0, 160).default(""),
  goal: z.preprocess(blank, z.enum(GOALS).optional()),
  cadence: z
    .object({
      /** Posts per week on X they want to keep up. */
      x: z.preprocess(blank, z.number().int().min(0).max(21).optional()),
      /** Reels per week on Instagram. */
      instagram: z.preprocess(blank, z.number().int().min(0).max(14).optional()),
    })
    .default({}),
  tone: z
    .array(z.enum(TONES))
    .max(4)
    .default([])
    .transform((t) => [...new Set(t)]),
  mainPlatform: z.preprocess(blank, z.enum(MAIN_PLATFORMS).optional()),
  /** "I'm just starting / no posts yet": June has nothing to learn from, so it leans on these answers. */
  startingFresh: z.boolean().default(false),
});
export type OnboardingAnswers = z.infer<typeof OnboardingAnswers>;

/** True when at least one answer was given (startingFresh alone does not count). */
export function hasAnswers(a: OnboardingAnswers): boolean {
  return Boolean(
    a.topics ||
      a.audience ||
      a.goal ||
      a.cadence.x !== undefined ||
      a.cadence.instagram !== undefined ||
      a.tone.length > 0 ||
      a.mainPlatform,
  );
}

/** The stored answers, else null. Never throws on old or partial rows. */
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
  const x = c.x ?? 0;
  const ig = c.instagram ?? 0;
  if (x > 0) parts.push(`${x} ${x === 1 ? "post" : "posts"} on X`);
  if (ig > 0) parts.push(`${ig} ${ig === 1 ? "Reel" : "Reels"}`);
  return parts.length > 0 ? `${parts.join(" and ")} a week` : "No set rhythm yet";
}
