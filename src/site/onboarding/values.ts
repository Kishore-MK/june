/**
 * What the Finish setup / Settings form shows: the saved account, or what the creator typed when
 * the server sent them back with an error (never a key or password).
 */
import type { OnboardingAnswers } from "./schema";

export interface SetupValues {
  x?: string | null;
  ig?: string | null;
  fresh?: boolean;
  topics?: string;
  audience?: string;
  goal?: string;
  cadenceX?: number;
  cadenceIg?: number;
  tone?: string[];
  main?: string;
}

export function valuesFromAccount(account: {
  xHandle: string | null;
  igHandle: string | null;
  startingFresh: boolean;
  onboarding: OnboardingAnswers | null;
}): SetupValues {
  const o = account.onboarding;
  return {
    x: account.xHandle,
    ig: account.igHandle,
    fresh: account.startingFresh,
    topics: o?.topics,
    audience: o?.audience,
    goal: o?.goal,
    cadenceX: o?.cadence.x,
    cadenceIg: o?.cadence.instagram,
    tone: o?.tone,
    main: o?.mainPlatform,
  };
}

function num(raw: string | undefined): number | undefined {
  return raw && /^\d{1,2}$/.test(raw) ? Number(raw) : undefined;
}

/** From the redirect's query (keys written by the setup handler's echo()). */
export function valuesFromQuery(one: (k: string) => string | undefined): SetupValues {
  return {
    x: one("x"),
    ig: one("ig"),
    fresh: one("fresh") === "1",
    topics: one("topics"),
    audience: one("audience"),
    goal: one("goal"),
    cadenceX: num(one("cx")),
    cadenceIg: num(one("ci")),
    tone: (one("tone") ?? "").split(",").filter(Boolean),
    main: one("main"),
  };
}
