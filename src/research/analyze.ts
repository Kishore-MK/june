/**
 * Deterministic research math (no LLM): clean untrusted text, dedupe, rank, pick references and
 * compute simple patterns. Pure functions, unit-tested.
 */
import { safeUrl } from "@/monid/normalize";
import { CAPS, type OpenerStyle, type Patterns, type Reference } from "./schema";
import type { Candidate } from "./sources";

export const MAX_REFERENCES = 6;
/** One platform may not fill every slot when several answered. */
export const MAX_PER_PLATFORM = 4;
export const HOOK_WORDS = 25;
const RECENT_DAYS = 180;

/**
 * Untrusted web text → one safe line: no control or zero-width characters, no markup brackets,
 * collapsed whitespace, capped length.
 */
export function clean(text: string | undefined, max: number): string {
  if (!text) return "";
  const s = text
    // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control characters is the point
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, " ")
    .replace(/[<>`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1).trimEnd()}…`;
}

export function firstWords(text: string | undefined, n = HOOK_WORDS): string {
  const words = clean(text, 2000).split(" ").filter(Boolean);
  if (words.length === 0) return "";
  const head = words.slice(0, n).join(" ");
  return clean(words.length > n ? `${head}…` : head, CAPS.hook);
}

function ageDays(postedAt: string | undefined, now: Date): number | null {
  if (!postedAt) return null;
  const t = Date.parse(postedAt);
  if (Number.isNaN(t)) return null;
  return Math.max(0, (now.getTime() - t) / 86_400_000);
}

/**
 * Popularity on a log scale (views, or likes × 20 when views are missing), times a recency weight:
 * 1 within ~6 months, fading to 0.4 over the next two years, 0.85 when the date is unknown.
 */
export function score(c: Candidate, now: Date): number {
  const reach = Math.max(c.views ?? 0, (c.likes ?? 0) * 20);
  const popularity = Math.log10(1 + reach) + 0.3 * Math.log10(1 + (c.likes ?? 0));
  const age = ageDays(c.postedAt, now);
  const weight =
    age === null ? 0.85 : age <= RECENT_DAYS ? 1 : Math.max(0.4, 1 - (age - RECENT_DAYS) / 730);
  return popularity * weight;
}

/** Drops unsafe URLs and repeats (same platform + id, or same URL). Keeps the first seen. */
export function dedupe(candidates: Candidate[]): Candidate[] {
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const c of candidates) {
    const url = safeUrl(c.url);
    if (!url) continue;
    const keys = [`${c.platform}:${c.id}`, url];
    if (keys.some((k) => seen.has(k))) continue;
    for (const k of keys) seen.add(k);
    out.push({ ...c, url });
  }
  return out;
}

export function rank(candidates: Candidate[], now: Date): Candidate[] {
  return dedupe(candidates)
    .map((c) => ({ c, s: score(c, now) }))
    .sort((a, b) => b.s - a.s)
    .map(({ c }) => c);
}

/** Top `limit` with at most MAX_PER_PLATFORM from one platform (unless nothing else is left). */
export function pickTop(ranked: Candidate[], limit = MAX_REFERENCES): Candidate[] {
  const picked: Candidate[] = [];
  const perPlatform = new Map<string, number>();
  const skipped: Candidate[] = [];
  for (const c of ranked) {
    if (picked.length >= limit) break;
    const n = perPlatform.get(c.platform) ?? 0;
    if (n >= MAX_PER_PLATFORM) {
      skipped.push(c);
      continue;
    }
    perPlatform.set(c.platform, n + 1);
    picked.push(c);
  }
  for (const c of skipped) if (picked.length < limit) picked.push(c);
  return picked;
}

export function toReference(c: Candidate, i: number, transcript?: string): Reference {
  const fromTranscript = transcript ? firstWords(transcript) : "";
  const fromCaption = !fromTranscript && c.caption ? firstWords(c.caption) : "";
  const ref: Reference = {
    ref: `r${i + 1}`,
    title: clean(c.title, CAPS.title) || "Untitled video",
    url: c.url,
    platform: c.platform,
  };
  if (c.views !== undefined) ref.views = c.views;
  if (c.likes !== undefined) ref.likes = c.likes;
  if (c.postedAt) ref.postedAt = c.postedAt.slice(0, 10);
  if (c.durationSec !== undefined) ref.durationSec = c.durationSec;
  const channel = clean(c.channel, CAPS.channel);
  if (channel) ref.channel = channel;
  if (fromTranscript) {
    ref.hook = fromTranscript;
    ref.hookSource = "transcript";
  } else if (fromCaption) {
    ref.hook = fromCaption;
    ref.hookSource = "caption";
  }
  return ref;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const m = s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
  return Math.round(m);
}

/** Classifies how a hook opens (its first sentence). */
export function openerStyle(hook: string): OpenerStyle {
  const first = hook.split(/(?<=[.!?])\s/)[0]?.toLowerCase() ?? "";
  const head = first.split(" ").slice(0, 6).join(" ");
  if (first.includes("?") || /^(what|why|how|ever|do|did|is|are|can|would|have)\b/.test(head))
    return "question";
  if (/^(you|your|if you|you're|stop|don't)\b/.test(head)) return "you";
  if (/^(introducing|meet|this is|here's|say hello|today we|we're launching|we just)\b/.test(head))
    return "reveal";
  if (/\d/.test(head)) return "number";
  if (/^(i|we|my|when i|last|so i)\b/.test(head)) return "story";
  return "statement";
}

const STOPWORDS = new Set(
  (
    "a an and are as at be but by for from has have how i in into is it its just my new not of on or our " +
    "so that the this to up us was we what when why with you your vs via de la el en le les des du un une " +
    "video videos shorts short official full part ep episode amp http https www com"
  ).split(" "),
);

/** Most frequent words (≥ 2 uses) across titles and hooks, minus stopwords and topic words. */
export function commonWords(texts: string[], topic: string, limit = 8): string[] {
  const skip = new Set(topic.toLowerCase().split(/[^a-z0-9]+/));
  const counts = new Map<string, number>();
  for (const t of texts) {
    const words = new Set(
      t
        .toLowerCase()
        .replace(/https?:\/\/\S+/g, " ")
        .split(/[^a-z0-9#']+/)
        .map((w) => w.replace(/^'+|'+$/g, ""))
        .filter((w) => w.length >= 3 && w.length <= CAPS.word && !STOPWORDS.has(w) && !skip.has(w)),
    );
    for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([w]) => w);
}

export function patterns(all: Candidate[], refs: Reference[], topic: string): Patterns {
  const durations = all.map((c) => c.durationSec).filter((d): d is number => d !== undefined);
  const views = all.map((c) => c.views).filter((v): v is number => v !== undefined);
  const hooks = refs.map((r) => r.hook).filter((h): h is string => Boolean(h));
  const openerCounts = new Map<OpenerStyle, number>();
  for (const h of hooks) {
    const s = openerStyle(h);
    openerCounts.set(s, (openerCounts.get(s) ?? 0) + 1);
  }
  return {
    sample: all.length,
    medianDurationSec: median(durations),
    shareUnder60s:
      durations.length > 0
        ? Math.round((durations.filter((d) => d < 60).length / durations.length) * 100) / 100
        : null,
    medianViews: median(views),
    commonWords: commonWords([...all.map((c) => clean(c.title, 300)), ...hooks], topic),
    openers: [...openerCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([style, count]) => ({ style, count })),
  };
}
