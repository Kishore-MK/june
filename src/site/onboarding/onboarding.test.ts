import { describe, expect, it } from "vitest";
import { parseHandles } from "@/auth/setup";
import { needsSetup } from "./gate";
import {
  cadenceLine,
  isStartingFresh,
  OnboardingAnswers,
  parseOnboardingForm,
  readOnboarding,
} from "./schema";
import { valuesFromQuery } from "./values";

const GOOD = {
  topics: "  Home   coffee ",
  audience: "",
  goal: "community",
  cadence: { x: 21, instagram: 0 },
  tone: ["calm", "calm", "honest"],
  mainPlatform: "x",
  startingFresh: true,
};

function body(fields: Record<string, string>, tones: string[] = ["warm"]) {
  const p = new URLSearchParams(fields);
  for (const t of tones) p.append("tone", t);
  return p;
}

describe("onboarding answers", () => {
  it("accepts good answers, tidies text and drops repeated tones", () => {
    const a = OnboardingAnswers.parse(GOOD);
    expect(a.topics).toBe("Home coffee");
    expect(a.tone).toEqual(["calm", "honest"]);
    expect(a.cadence).toEqual({ x: 21, instagram: 0 });
  });

  it("refuses out-of-range or unknown values", () => {
    const bad = [
      { ...GOOD, topics: "a" },
      { ...GOOD, topics: "x".repeat(201) },
      { ...GOOD, audience: "y".repeat(161) },
      { ...GOOD, goal: "fame" },
      { ...GOOD, cadence: { x: 22, instagram: 0 } },
      { ...GOOD, cadence: { x: 1, instagram: 15 } },
      { ...GOOD, cadence: { x: 1.5, instagram: 1 } },
      { ...GOOD, tone: [] },
      { ...GOOD, tone: ["funny", "honest", "bold", "calm", "warm"] },
      { ...GOOD, tone: ["sarcastic"] },
      { ...GOOD, mainPlatform: "tiktok" },
      { ...GOOD, startingFresh: "yes" },
    ];
    for (const b of bad) expect(OnboardingAnswers.safeParse(b).success).toBe(false);
  });

  it("reads stored json safely: partial rows are not answers, but 'starting fresh' still counts", () => {
    expect(readOnboarding(null)).toBeNull();
    expect(readOnboarding({ startingFresh: true })).toBeNull();
    expect(readOnboarding("nope")).toBeNull();
    expect(readOnboarding(GOOD)?.goal).toBe("community");
    expect(isStartingFresh({ startingFresh: true })).toBe(true);
    expect(isStartingFresh({ startingFresh: "true" })).toBe(false);
    expect(isStartingFresh(null)).toBe(false);
  });

  it("parses the form and names the first field to fix", () => {
    const ok = parseOnboardingForm(
      body({
        topics: "Coffee",
        goal: "grow",
        cadence_x: "3",
        cadence_ig: "5",
        main_platform: "both",
        starting_fresh: "on",
      }),
    );
    expect(ok).toEqual({
      ok: true,
      value: {
        topics: "Coffee",
        audience: "",
        goal: "grow",
        cadence: { x: 3, instagram: 5 },
        tone: ["warm"],
        mainPlatform: "both",
        startingFresh: true,
      },
    });
    const bad = parseOnboardingForm(body({ topics: "", goal: "x", cadence_x: "-1" }, []));
    expect(bad).toEqual({
      ok: false,
      errors: ["topics", "goal", "cadence", "tone", "platform"],
    });
  });

  it("says the rhythm in plain words", () => {
    expect(cadenceLine({ x: 7, instagram: 1 })).toBe("7 posts on X and 1 Reel a week");
    expect(cadenceLine({ x: 0, instagram: 3 })).toBe("3 Reels a week");
    expect(cadenceLine({ x: 0, instagram: 0 })).toBe("No set rhythm yet");
  });

  it("reads echoed form values back from the query", () => {
    const q: Record<string, string> = { x: "mia", fresh: "1", cx: "7", ci: "x", tone: "warm,bold" };
    const v = valuesFromQuery((k) => q[k]);
    expect(v).toMatchObject({ x: "mia", fresh: true, cadenceX: 7, tone: ["warm", "bold"] });
    expect(v.cadenceIg).toBeUndefined();
  });
});

describe("handles step", () => {
  it("needs a handle or 'just starting', never a key", () => {
    expect(parseHandles(new URLSearchParams({ x_handle: "@Mia" }))).toEqual({
      ok: true,
      value: { xHandle: "mia", igHandle: null, startingFresh: false },
    });
    expect(parseHandles(new URLSearchParams({ starting_fresh: "on" }))).toEqual({
      ok: true,
      value: { xHandle: null, igHandle: null, startingFresh: true },
    });
    expect(parseHandles(new URLSearchParams({ x_handle: "@" }))).toEqual({
      ok: false,
      errors: ["handles"],
    });
    expect(
      parseHandles(new URLSearchParams({ ig_handle: "bad handle", starting_fresh: "on" })),
    ).toEqual({ ok: false, errors: ["ig_format"] });
  });
});

describe("dashboard gate", () => {
  it("shows Finish setup until handles-or-fresh and the answers both exist (no key needed)", () => {
    const answers = OnboardingAnswers.parse(GOOD);
    expect(needsSetup({ ready: false, onboarding: null })).toBe(true);
    expect(needsSetup({ ready: true, onboarding: null })).toBe(true);
    expect(needsSetup({ ready: false, onboarding: answers })).toBe(true);
    expect(needsSetup({ ready: true, onboarding: answers })).toBe(false);
  });
});
