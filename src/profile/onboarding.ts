/**
 * The creator's onboarding answers (creators.onboarding) as June hands them to Claude.
 * The dashboard owns their shape, so they are read as unknown JSON: only top-level string,
 * number and string-array fields pass, with short keys and capped lengths. Creator-written data.
 */
import { cleanText, trimText } from "@/learn/text";

export const ONBOARDING_MAX_KEYS = 12;
const KEY_RE = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const STRING_MAX = 200;
const ITEM_MAX = 60;
const ITEMS_MAX = 8;

export type OnboardingView = Record<string, string | number | string[]>;

function cleanString(s: string, max: number): string {
  return trimText(cleanText(s).replace(/\s+/g, " "), max);
}

export function onboardingView(raw: unknown): OnboardingView | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const out: OnboardingView = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (Object.keys(out).length >= ONBOARDING_MAX_KEYS) break;
    if (!KEY_RE.test(key)) continue;
    if (typeof value === "string") {
      const s = cleanString(value, STRING_MAX);
      if (s) out[key] = s;
    } else if (typeof value === "number" && Number.isFinite(value)) {
      out[key] = value;
    } else if (Array.isArray(value) && value.every((v) => typeof v === "string")) {
      const items = (value as string[])
        .map((v) => cleanString(v, ITEM_MAX))
        .filter(Boolean)
        .slice(0, ITEMS_MAX);
      if (items.length > 0) out[key] = items;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}
