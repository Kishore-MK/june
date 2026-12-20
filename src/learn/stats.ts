/**
 * Engagement, medians and post summaries. Plain statistics, no model calls (plans/04, "learning loop").
 */
import type { Metrics, Platform, Post, PostSummary } from "@/core/contracts";
import { trimText } from "./text";

/** Summary text cap from the PostSummary contract. */
export const SUMMARY_TEXT_MAX = 220;

/** Engagement used everywhere: likes + 2*comments + 3*shares. Views are not used (often missing). */
export function engagement(m: Metrics): number {
  return m.likes + 2 * m.comments + 3 * m.shares;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1
    ? (s[mid] as number)
    : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}

/**
 * The creator's own original posts: reposts carry someone else's text and metrics, and replies
 * live in other people's threads, so both would skew the median and the patterns.
 */
export function learnablePosts(posts: readonly Post[]): Post[] {
  return posts.filter((p) => p.kind !== "repost" && p.kind !== "reply");
}

/** Median engagement of the creator's original posts (falls back to all posts, 0 when empty). */
export function medianEngagement(posts: Post[]): number {
  const own = learnablePosts(posts);
  return median((own.length > 0 ? own : posts).map((p) => engagement(p.metrics)));
}

/** Engagement divided by the median, rounded to 2 decimals. A zero median counts as 1. */
export function vsMedian(m: Metrics, med: number): number {
  return round2(engagement(m) / Math.max(med, 1));
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function byNewest(a: Post, b: Post): number {
  return Date.parse(b.postedAt) - Date.parse(a.postedAt);
}

function toSummary(p: Post, med: number, textMax: number): PostSummary {
  return {
    id: p.id,
    platform: p.platform,
    text: trimText(p.text, Math.min(textMax, SUMMARY_TEXT_MAX)),
    postedAt: p.postedAt,
    metrics: p.metrics,
    vsMedian: vsMedian(p.metrics, med),
  };
}

/**
 * Newest `limit` posts (reposts left out) as summaries, each compared to `median`.
 * Pass posts from one platform with that platform's median.
 */
export function summarize(posts: Post[], median: number, limit: number): PostSummary[] {
  return posts
    .filter((p) => p.kind !== "repost")
    .sort(byNewest)
    .slice(0, Math.max(0, limit))
    .map((p) => toSummary(p, median, SUMMARY_TEXT_MAX));
}

/** Per-platform medians of the creator's original posts. */
export function platformMedians(posts: readonly Post[]): Record<Platform, number> {
  return {
    x: medianEngagement(posts.filter((p) => p.platform === "x")),
    instagram: medianEngagement(posts.filter((p) => p.platform === "instagram")),
  };
}

/**
 * Newest posts across both platforms, balanced: platforms take turns (newest first) until `limit`,
 * so an Instagram-light creator still gets their X posts and vice versa. Each post is compared to
 * its own platform's median. Result is sorted newest first.
 */
export function recentSummaries(
  posts: readonly Post[],
  limit: number,
  textMax = SUMMARY_TEXT_MAX,
): PostSummary[] {
  const medians = platformMedians(posts);
  const queues = (["x", "instagram"] as const).map((pl) =>
    posts.filter((p) => p.platform === pl && p.kind !== "repost").sort(byNewest),
  );
  const picked: Post[] = [];
  while (picked.length < limit && queues.some((q) => q.length > 0)) {
    for (const q of queues) {
      const next = q.shift();
      if (next && picked.length < limit) picked.push(next);
    }
  }
  return picked.sort(byNewest).map((p) => toSummary(p, medians[p.platform], textMax));
}
