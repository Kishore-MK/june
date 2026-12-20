/**
 * Feature extractors for the observation engine (plans/04, "Features checked per post").
 * Each feature is a yes/no question about one post. Keys are "<platform>:<feature id>".
 */
import type { Platform, Post } from "@/core/contracts";
import {
  bodyText,
  cleanText,
  emojiCount,
  hashtagCount,
  lower,
  stripUrls,
  visibleLength,
} from "./text";

export interface FeatureCtx {
  /** Trend topics (keywords or hashtags) for the "rides a trend" feature. Empty disables it. */
  trendTopics: readonly string[];
  /** IANA time zone for posting-hour buckets. Defaults to UTC. */
  timeZone: string;
}

export interface Feature {
  id: string;
  platforms: readonly Platform[];
  /** Human label; `{P}` becomes "X" or "Instagram". */
  label: string;
  /** Default rule when posts with the feature do better. */
  doRule: string;
  /** Default rule when posts with the feature do worse. */
  dontRule: string;
  test(post: Post, ctx: FeatureCtx): boolean;
}

export const PLATFORM_NAME: Record<Platform, string> = { x: "X", instagram: "Instagram" };

const PERSONAL_OPENER =
  /^(i|i'm|i’m|my|me|today i|yesterday i?|last (?:night|week|month|year)|when i|years ago|story ?time|confession|true story)\b/u;

/** Strips leading emoji, quotes and punctuation so "🚀 I shipped" still counts as an "I" opener. */
function opening(text: string): string {
  return lower(cleanText(stripUrls(text))).replace(/^[^\p{L}\p{N}]+/u, "");
}

const hourFormatters = new Map<string, Intl.DateTimeFormat>();

/** Hour of day (0–23) of an ISO timestamp in the given time zone. */
export function hourIn(iso: string, timeZone: string): number {
  let f = hourFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone });
    hourFormatters.set(timeZone, f);
  }
  const part = f.formatToParts(new Date(iso)).find((p) => p.type === "hour");
  return Number(part?.value ?? 0) % 24;
}

interface HourBucket {
  id: string;
  name: string;
  from: number;
  /** Exclusive end hour; may wrap past midnight. */
  to: number;
}

export const HOUR_BUCKETS: readonly HourBucket[] = [
  { id: "hour_morning", name: "morning", from: 5, to: 12 },
  { id: "hour_afternoon", name: "afternoon", from: 12, to: 17 },
  { id: "hour_evening", name: "evening", from: 17, to: 23 },
  { id: "hour_night", name: "late night", from: 23, to: 5 },
];

function inBucket(hour: number, b: HourBucket): boolean {
  return b.from < b.to ? hour >= b.from && hour < b.to : hour >= b.from || hour < b.to;
}

const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

/** Normalized trend topics: lowercase, no leading "#", at least 3 characters. */
export function normalizeTopics(topics: readonly string[]): string[] {
  return [
    ...new Set(topics.map((t) => lower(t).replace(/^#/, "").trim()).filter((t) => t.length >= 3)),
  ];
}

export function ridesTrend(text: string, topics: readonly string[]): boolean {
  const t = lower(text);
  return topics.some((topic) => {
    const compact = topic.replace(/\s+/g, "");
    if (t.includes(`#${compact}`)) return true;
    const escaped = topic.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "u").test(t);
  });
}

/** Trailing emoji (including ZWJ sequences and variation selectors) and whitespace. */
const TRAILING_EMOJI = /(?:\p{Extended_Pictographic}|\u200d|\ufe0f|\s)+$/u;

const BOTH: readonly Platform[] = ["x", "instagram"];
const IG: readonly Platform[] = ["instagram"];

export const FEATURES: readonly Feature[] = [
  {
    id: "ends_with_question",
    platforms: BOTH,
    label: "{P} posts that end with a question",
    doRule: "End {P} posts with a question.",
    dontRule: "Don't end {P} posts with a question.",
    test: (p) => /\?[\s"'”’)\]]*$/u.test(bodyText(p.text).replace(TRAILING_EMOJI, "")),
  },
  {
    id: "has_number",
    platforms: BOTH,
    label: "{P} posts that include a number",
    doRule: "Include a specific number in {P} posts.",
    dontRule: "Keep numbers out of {P} posts.",
    test: (p) => /\p{Nd}/u.test(stripUrls(p.text).replace(/[#@][\p{L}\p{N}_.]+/gu, " ")),
  },
  {
    id: "length_short",
    platforms: BOTH,
    label: "{P} posts under 100 characters",
    doRule: "Keep {P} posts under 100 characters.",
    dontRule: "Avoid very short {P} posts (under 100 characters).",
    test: (p) => visibleLength(p.text) < 100,
  },
  {
    id: "length_long",
    platforms: BOTH,
    label: "{P} posts over 200 characters",
    doRule: "Write longer {P} posts (over 200 characters).",
    dontRule: "Keep {P} posts under 200 characters.",
    test: (p) => visibleLength(p.text) > 200,
  },
  {
    id: "personal_opener",
    platforms: BOTH,
    label: '{P} posts that open with "I" or a personal story',
    doRule: 'Open {P} posts with a personal story ("I…").',
    dontRule: 'Don\'t open {P} posts with "I…"; lead with the idea.',
    test: (p) => PERSONAL_OPENER.test(opening(p.text)),
  },
  {
    id: "list_or_breaks",
    platforms: BOTH,
    label: "{P} posts with a list or line breaks",
    doRule: "Use line breaks or a short list in {P} posts.",
    dontRule: "Keep {P} posts as one tight paragraph.",
    test: (p) => {
      const t = cleanText(p.text);
      return t.includes("\n") || /^\s*(?:[-•*–]|\d+[.)])\s/mu.test(t);
    },
  },
  {
    id: "emoji_2plus",
    platforms: BOTH,
    label: "{P} posts with 2 or more emoji",
    doRule: "Use a couple of emoji in {P} posts.",
    dontRule: "Go easy on emoji in {P} posts (fewer than 2).",
    test: (p) => emojiCount(p.text) >= 2,
  },
  {
    id: "hashtags_3plus",
    platforms: IG,
    label: "Instagram captions with 3 or more hashtags",
    doRule: "Add 3–5 relevant hashtags to Instagram captions.",
    dontRule: "Use fewer than 3 hashtags on Instagram.",
    test: (p) => hashtagCount(p.text) >= 3,
  },
  {
    id: "no_hashtags",
    platforms: IG,
    label: "Instagram captions with no hashtags",
    doRule: "Skip hashtags on Instagram.",
    dontRule: "Always add a few hashtags on Instagram.",
    test: (p) => hashtagCount(p.text) === 0,
  },
  ...HOUR_BUCKETS.map(
    (b): Feature => ({
      id: b.id,
      platforms: BOTH,
      label: `{P} posts published ${hh(b.from)}–${hh(b.to)} ({TZ})`,
      doRule: `Post on {P} between ${hh(b.from)} and ${hh(b.to)} ({TZ}).`,
      dontRule: `Avoid posting on {P} between ${hh(b.from)} and ${hh(b.to)} ({TZ}).`,
      test: (p, ctx) => inBucket(hourIn(p.postedAt, ctx.timeZone), b),
    }),
  ),
  {
    id: "kind_reel",
    platforms: IG,
    label: "Instagram reels",
    doRule: "Favor reels on Instagram.",
    dontRule: "Post fewer reels on Instagram; your other formats do better.",
    test: (p) => p.kind === "reel" || p.kind === "video",
  },
  {
    id: "kind_carousel",
    platforms: IG,
    label: "Instagram carousels",
    doRule: "Favor carousels on Instagram.",
    dontRule: "Post fewer carousels on Instagram; your other formats do better.",
    test: (p) => p.kind === "carousel",
  },
  {
    id: "kind_image",
    platforms: IG,
    label: "Instagram single-image posts",
    doRule: "Favor single-image posts on Instagram.",
    dontRule: "Post fewer single images on Instagram; reels or carousels do better.",
    test: (p) => p.kind === "image",
  },
  {
    id: "rides_trend",
    platforms: BOTH,
    label: "{P} posts that ride a trending topic",
    doRule: "Ride a current trend in {P} posts.",
    dontRule: "Skip trend-chasing on {P}; your evergreen posts do better.",
    test: (p, ctx) => ctx.trendTopics.length > 0 && ridesTrend(p.text, ctx.trendTopics),
  },
];

export function fillTemplate(template: string, platform: Platform, timeZone: string): string {
  return template.replaceAll("{P}", PLATFORM_NAME[platform]).replaceAll("{TZ}", timeZone);
}
