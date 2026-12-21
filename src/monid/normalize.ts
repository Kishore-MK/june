/**
 * Small, defensive helpers that turn provider JSON into the `Post` contract.
 * Provider output is untrusted: every field is read with a type check, unknown numbers become 0,
 * unknown views become null, and anything that does not parse as `Post` is dropped.
 */
import { Post } from "@/core/contracts";

type Kind = Post["kind"];

/** Longest text we keep per post (Instagram's caption limit). */
export const MAX_TEXT = 2200;

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function str(v: unknown): string {
  if (typeof v === "string") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return "";
}

function num(v: unknown): number | null {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v.replace(/,/g, "")) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

/** A count: missing, negative or non-numeric values become 0. */
export function toCount(v: unknown): number {
  const n = num(v);
  return n === null || n < 0 ? 0 : Math.round(n);
}

/** Views or plays: null when the provider does not report them. */
export function toViews(v: unknown): number | null {
  const n = num(v);
  return n === null || n < 0 ? null : Math.round(n);
}

const MONTHS: Record<string, number> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};
// X's legacy format, e.g. "Fri Sep 25 14:25:51 +0000 2026" (everyinfra passes it through as is).
const TWITTER_DATE =
  /^[A-Z][a-z]{2} ([A-Z][a-z]{2}) (\d{1,2}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2}) (\d{4})$/;

function fromTwitterDate(s: string): string | null {
  const m = TWITTER_DATE.exec(s);
  if (!m) return null;
  const [, mon, d, hh, mm, ss, sign, oh, om, y] = m;
  const month = MONTHS[mon ?? ""];
  if (month === undefined) return null;
  const offsetMin = (sign === "-" ? -1 : 1) * (Number(oh) * 60 + Number(om));
  const ms =
    Date.UTC(Number(y), month, Number(d), Number(hh), Number(mm), Number(ss)) - offsetMin * 60_000;
  return new Date(ms).toISOString();
}

/**
 * ISO 8601 (UTC) from epoch seconds, epoch milliseconds, an ISO string or X's legacy date string.
 * Returns null when the value cannot be read, so the caller can drop the post.
 */
export function toIso(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v) && v > 0) {
    const d = new Date(v > 1e12 ? v : v * 1000);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof v === "string") {
    const s = v.trim();
    if (!s) return null;
    if (/^\d+(\.\d+)?$/.test(s)) return toIso(Number(s));
    const tw = fromTwitterDate(s);
    if (tw) return tw;
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

/** An http(s) URL, or null. */
export function safeUrl(v: unknown): string | null {
  if (typeof v !== "string" || !v) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Instagram shortcode from a post or reel URL (stable across providers, unlike media ids). */
export function igShortcode(url: unknown): string | null {
  if (typeof url !== "string") return null;
  const m = /instagram\.com\/(?:[A-Za-z0-9._]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/.exec(url);
  return m?.[1] ?? null;
}

export function igPostUrl(shortcode: string): string {
  return `https://www.instagram.com/p/${shortcode}/`;
}

export function xPostUrl(handle: string, id: string): string {
  return `https://x.com/${handle || "i"}/status/${id}`;
}

/** Reads the first array found at one of `paths` (an empty path means the value itself). */
export function rowsAt(output: unknown, paths: string[][]): unknown[] | null {
  for (const path of paths) {
    let cur: unknown = output;
    for (const key of path) cur = isRecord(cur) ? cur[key] : undefined;
    if (Array.isArray(cur)) return cur;
  }
  return null;
}

export function xKind(o: {
  text: string;
  isRetweet?: unknown;
  isReply?: unknown;
  retweeted?: unknown;
}): Kind {
  if (o.isRetweet === true || o.text.startsWith("RT @") || isRecord(o.retweeted)) return "repost";
  if (o.isReply === true) return "reply";
  return "post";
}

export function igKind(mediaType: unknown, productType: unknown): Kind {
  const m = str(mediaType).toLowerCase();
  const p = str(productType).toLowerCase();
  if (p === "clips" || m.includes("reel") || p.includes("reel")) return "reel";
  if (p.includes("carousel") || /carousel|sidecar|album/.test(m)) return "carousel";
  if (m.includes("video") || p === "igtv") return "video";
  if (/image|photo/.test(m) || p === "feed") return "image";
  return "post";
}

/** Validates a candidate against the `Post` contract; returns null when it does not fit. */
export function toPost(candidate: {
  platform: "x" | "instagram";
  id: string;
  url: string | null;
  author: string;
  text: string;
  postedAt: string | null;
  kind: Kind;
  likes: unknown;
  comments: unknown;
  shares: unknown;
  views: unknown;
}): Post | null {
  const parsed = Post.safeParse({
    platform: candidate.platform,
    id: candidate.id,
    url: candidate.url,
    author: candidate.author,
    text: candidate.text.slice(0, MAX_TEXT),
    postedAt: candidate.postedAt,
    kind: candidate.kind,
    metrics: {
      likes: toCount(candidate.likes),
      comments: toCount(candidate.comments),
      shares: toCount(candidate.shares),
      views: toViews(candidate.views),
    },
  });
  return parsed.success ? parsed.data : null;
}

/** Keeps the first post per id, in order. */
export function dedupe(posts: Post[]): Post[] {
  const seen = new Set<string>();
  return posts.filter((p) => {
    const k = `${p.platform}:${p.id}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Giveaway and contest posts ("RT to win", "#concours", "sorteo") get huge engagement but are not
 * something a creator can ride, so they are never trends. Matched on whole words, any language
 * June has seen in real results.
 */
const GIVEAWAY =
  /(^|[^\p{L}])(give-?aways?|concours|gagne[zr]|sorteos?|sorteio|airdrops?|(re)?tweet to win|rt to win|rt ?(&|\+|and) ?follow|follow ?(&|\+|and) ?rt)(?![\p{L}])/iu;

export function looksLikeGiveaway(text: string): boolean {
  return GIVEAWAY.test(text);
}
