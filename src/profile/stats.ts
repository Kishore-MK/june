/**
 * Profile stats: the creator's cadence, timing, style and typical numbers per platform, computed
 * from their own posts with plain statistics (no model calls). Weekdays and hours are UTC.
 * Post text is untrusted data: it is only measured here, and top-post text is trimmed.
 */
import {
  type Platform,
  type PlatformProfileStats,
  type Post,
  type ProfileStats,
  ProfileStats as ProfileStatsSchema,
} from "@/core/contracts";
import { engagement, learnablePosts, median } from "@/learn/stats";
import { emojiCount, hashtagCount, stripUrls, trimText, visibleLength } from "@/learn/text";

const DAY_MS = 86_400_000;
export const CADENCE_WINDOW_DAYS = 30;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
type Weekday = (typeof WEEKDAYS)[number];
/** A weekday counts as active when it holds at least this share of posts. */
const ACTIVE_DAY_SHARE = 0.12;
const TOP_TEXT_MAX = 100;

function round(n: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function shareOf(posts: readonly Post[], test: (p: Post) => boolean): number {
  if (posts.length === 0) return 0;
  return round(posts.filter(test).length / posts.length);
}

function topKeys<K>(counts: Map<K, number>, limit: number, min = 1): K[] {
  return [...counts.entries()]
    .filter(([, n]) => n >= min)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([k]) => k);
}

const isReelLike = (p: Post) => p.kind === "reel" || p.kind === "video";

/** Stats for one platform, or null when the creator has no original posts there. */
export function platformStats(
  all: readonly Post[],
  platform: Platform,
  nowMs: number,
): PlatformProfileStats | null {
  const posts = learnablePosts(all.filter((p) => p.platform === platform)).filter((p) =>
    Number.isFinite(Date.parse(p.postedAt)),
  );
  if (posts.length === 0) return null;

  const since = nowMs - CADENCE_WINDOW_DAYS * DAY_MS;
  const recent = posts.filter((p) => {
    const t = Date.parse(p.postedAt);
    return t >= since && t <= nowMs + DAY_MS;
  });

  const days = new Map<Weekday, number>();
  const hours = new Map<number, number>();
  for (const p of posts) {
    const d = new Date(p.postedAt);
    const day = WEEKDAYS[d.getUTCDay()] as Weekday;
    days.set(day, (days.get(day) ?? 0) + 1);
    hours.set(d.getUTCHours(), (hours.get(d.getUTCHours()) ?? 0) + 1);
  }
  const minDay = Math.max(1, Math.ceil(posts.length * ACTIVE_DAY_SHARE));

  const views = posts.map((p) => p.metrics.views).filter((v): v is number => v !== null);
  const top = [...posts]
    .sort((a, b) => engagement(b.metrics) - engagement(a.metrics))
    .slice(0, 3)
    .map((p) => ({
      id: p.id,
      text: trimText(p.text.replace(/\s+/g, " ").trim(), TOP_TEXT_MAX),
      url: p.url,
      likes: p.metrics.likes,
      engagement: engagement(p.metrics),
      views: p.metrics.views,
    }));

  return {
    sample: posts.length,
    postsPerWeek: round((recent.length / CADENCE_WINDOW_DAYS) * 7, 1),
    bestWeekdays: topKeys(days, 4, minDay),
    bestHoursUtc: topKeys(hours, 3),
    medianLength: Math.round(median(posts.map((p) => visibleLength(p.text)))),
    share: {
      question: shareOf(posts, (p) => stripUrls(p.text).includes("?")),
      hashtags: shareOf(posts, (p) => hashtagCount(p.text) > 0),
      emoji: shareOf(posts, (p) => emojiCount(p.text) > 0),
      links: shareOf(posts, (p) => /https?:\/\//i.test(p.text)),
    },
    median: {
      likes: median(posts.map((p) => p.metrics.likes)),
      comments: median(posts.map((p) => p.metrics.comments)),
      views: views.length > 0 ? median(views) : null,
    },
    topPosts: top,
    reelShare: platform === "instagram" ? shareOf(posts, isReelLike) : null,
  };
}

/**
 * Profile stats from the creator's own posts (both platforms mixed is fine). Pure: same posts and
 * clock give the same result. `instagramAccount` comes from the Instagram profile endpoint.
 */
export function computeProfileStats(
  posts: readonly Post[],
  nowMs: number,
  instagramAccount: ProfileStats["instagramAccount"] = null,
): ProfileStats {
  return {
    version: 1,
    computedAt: new Date(nowMs).toISOString(),
    timezone: "UTC",
    x: platformStats(posts, "x", nowMs),
    instagram: platformStats(posts, "instagram", nowMs),
    instagramAccount,
  };
}

/** Reads stored profile_stats; anything that no longer fits the schema counts as none. */
export function parseProfileStats(v: unknown): ProfileStats | null {
  const r = ProfileStatsSchema.safeParse(v);
  return r.success ? r.data : null;
}
