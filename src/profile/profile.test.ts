import { describe, expect, it } from "vitest";
import { type Post, ProfileStats } from "@/core/contracts";
import { readProfile } from "@/site/dashboard/profile";
import { computeProfileStats, onboardingView, parseProfileStats, platformStats } from "./index";

const NOW = Date.parse("2026-12-21T12:00:00Z");
const DAY = 86_400_000;

function post(
  over: Partial<Post> & { likes?: number; comments?: number; views?: number | null },
): Post {
  const { likes = 10, comments = 1, views = null, ...rest } = over;
  return {
    platform: "x",
    id: Math.random().toString(36).slice(2),
    url: null,
    author: "me",
    text: "A plain post",
    postedAt: new Date(NOW - DAY).toISOString(),
    kind: "post",
    metrics: { likes, comments, shares: 0, views },
    ...rest,
  };
}

describe("platformStats", () => {
  it("measures cadence, timing (UTC), style and typical numbers from original posts", () => {
    // 8 X posts in the last 30 days, all Mondays 14:00 or Tuesdays 09:00 UTC.
    const mon = Date.parse("2026-12-14T14:00:00Z");
    const tue = Date.parse("2026-12-15T09:00:00Z");
    const at = (t: number) => new Date(t).toISOString();
    const posts = [
      post({ id: "a", postedAt: at(mon), text: "What do you ship? 🚀", likes: 100 }),
      post({ id: "b", postedAt: at(mon - 7 * DAY), text: "Shipped #buildinpublic", likes: 20 }),
      post({ id: "c", postedAt: at(mon - 14 * DAY), text: "Link https://x.co/a", likes: 30 }),
      post({ id: "d", postedAt: at(mon - 21 * DAY), likes: 40 }),
      post({ id: "e", postedAt: at(tue), likes: 50 }),
      post({ id: "f", postedAt: at(tue - 7 * DAY), likes: 60 }),
      post({ id: "g", postedAt: at(tue - 14 * DAY), likes: 70 }),
      post({ id: "h", postedAt: at(tue - 21 * DAY), likes: 80 }),
      // Old post: counts for style, not for cadence.
      post({ id: "old", postedAt: at(NOW - 90 * DAY), likes: 5 }),
      // Reposts and replies are left out entirely.
      post({ id: "rt", kind: "repost", likes: 9999 }),
      post({ id: "re", kind: "reply", likes: 9999 }),
    ];
    const s = platformStats(posts, "x", NOW);
    expect(s).not.toBeNull();
    if (!s) return;
    expect(s.sample).toBe(9);
    expect(s.postsPerWeek).toBeCloseTo((8 / 30) * 7, 1);
    expect(s.bestWeekdays.slice(0, 2).sort()).toEqual(["Mon", "Tue"]);
    expect(s.bestHoursUtc.slice(0, 2).sort((a, b) => a - b)).toEqual([9, 14]);
    expect(s.share.question).toBeCloseTo(1 / 9, 2);
    expect(s.share.hashtags).toBeCloseTo(1 / 9, 2);
    expect(s.share.emoji).toBeCloseTo(1 / 9, 2);
    expect(s.share.links).toBeCloseTo(1 / 9, 2);
    expect(s.median.likes).toBe(50);
    expect(s.median.views).toBeNull();
    expect(s.topPosts.map((t) => t.id)).toEqual(["a", "h", "g"]);
    expect(s.reelShare).toBeNull();
  });

  it("reports the Reel share and median views on Instagram", () => {
    const posts = [
      post({ platform: "instagram", kind: "reel", views: 1000 }),
      post({ platform: "instagram", kind: "video", views: 3000 }),
      post({ platform: "instagram", kind: "image" }),
      post({ platform: "instagram", kind: "carousel" }),
    ];
    const s = platformStats(posts, "instagram", NOW);
    expect(s?.reelShare).toBe(0.5);
    expect(s?.median.views).toBe(2000);
  });

  it("is null for a platform with no original posts", () => {
    expect(platformStats([post({ kind: "repost" })], "x", NOW)).toBeNull();
    expect(platformStats([], "instagram", NOW)).toBeNull();
  });
});

describe("computeProfileStats", () => {
  it("fits the ProfileStats contract and trims top-post text", () => {
    const long = "word ".repeat(80);
    const stats = computeProfileStats(
      [post({ text: long }), post({ platform: "instagram", kind: "reel" })],
      NOW,
    );
    expect(ProfileStats.parse(stats)).toEqual(stats);
    expect(stats.timezone).toBe("UTC");
    expect(stats.x?.topPosts[0]?.text.length).toBeLessThanOrEqual(100);
    expect(parseProfileStats(stats)).toEqual(stats);
    expect(parseProfileStats({ version: 2 })).toBeNull();
  });

  it("uses field names the dashboard's profile reader accepts", () => {
    const mon = Date.parse("2026-12-14T14:00:00Z");
    const stats = computeProfileStats(
      [
        post({ postedAt: new Date(mon).toISOString(), url: "https://x.com/me/status/1", likes: 7 }),
        post({ platform: "instagram", kind: "reel", postedAt: new Date(mon).toISOString() }),
      ],
      NOW,
    );
    const view = readProfile(stats);
    const x = view?.platforms.find((p) => p.platform === "x");
    expect(x?.bestDays).toEqual(["Monday"]);
    expect(x?.bestHours).toEqual([14]);
    expect(x?.postsPerWeek).not.toBeNull();
    expect(x?.medianLength).not.toBeNull();
    expect(x?.topPosts[0]).toMatchObject({ url: "https://x.com/me/status/1", likes: 7 });
    expect(view?.platforms.find((p) => p.platform === "instagram")?.reelsShare).toBe(100);
  });
});

describe("onboardingView", () => {
  it("keeps only simple fields with short keys, capped", () => {
    const many = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, `v${i}`]));
    expect(Object.keys(onboardingView(many) ?? {})).toHaveLength(12);
    expect(
      onboardingView({
        tone: "warm\u0007 and\n\nplain",
        list: ["a", 2],
        n: Number.NaN,
        empty: "",
      }),
    ).toEqual({ tone: "warm and plain" });
    expect(onboardingView(null)).toBeNull();
    expect(onboardingView(["a"])).toBeNull();
  });
});
