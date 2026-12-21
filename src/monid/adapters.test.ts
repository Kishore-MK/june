import { describe, expect, it } from "vitest";
import { Post } from "@/core/contracts";
import {
  anyapiHashtagTop,
  anyapiSearch,
  anyapiUserPosts,
  cleanHashtag,
  cleanKeyword,
  crawl4aiUserTweets,
  type EndpointSpec,
  everyinfraHashtag,
  everyinfraSearch,
  everyinfraUserPosts,
  IG_HASHTAG,
  IG_USER_POSTS,
  type Normalized,
  sftPosts,
  X_SEARCH,
  X_USER_POSTS,
  xTrendQuery,
} from "./adapters";
import anyapiHashtagFx from "./fixtures/anyapi_instagram.hashtag_top_posts.json";
import anyapiSearchFx from "./fixtures/anyapi_twitter.search.json";
import anyapiUserPostsFx from "./fixtures/anyapi_twitter.user_posts.json";
import crawl4aiFx from "./fixtures/crawl4ai_x_user-tweets.json";
import everyinfraHashtagFx from "./fixtures/everyinfra_instagram_hashtag.json";
import everyinfraUserPostsFx from "./fixtures/everyinfra_instagram_user_posts.json";
import everyinfraSearchFx from "./fixtures/everyinfra_twitter_search.json";
import sftFx from "./fixtures/sft_free_instagram_posts.json";

const user = { handle: "june_demo", limit: 12 };
const topic = { topic: "ai agents" };

function posts(n: Normalized): Post[] {
  expect(n.status).toBe("ok");
  if (n.status !== "ok") throw new Error("not ok");
  for (const p of n.posts) expect(() => Post.parse(p)).not.toThrow();
  return n.posts;
}

describe("adapter chains", () => {
  it("lists primary then fallback, as in plans/06", () => {
    const names = (c: EndpointSpec<never>[]) => c.map((s) => `${s.provider} ${s.endpoint}`);
    expect(names(X_USER_POSTS)).toEqual(["anyapi /twitter.user_posts", "crawl4ai /x/user-tweets"]);
    expect(names(X_SEARCH)).toEqual(["anyapi /twitter.search", "everyinfra /twitter/search"]);
    expect(names(IG_USER_POSTS)).toEqual([
      "sft /free/instagram/posts",
      "everyinfra /instagram/user_posts",
    ]);
    expect(names(IG_HASHTAG)).toEqual([
      "anyapi /instagram.hashtag_top_posts",
      "everyinfra /instagram/hashtag",
    ]);
  });

  it("keeps the free Instagram endpoint free and caps per-result endpoints", () => {
    expect(sftPosts.maxCost).toBe(0);
    expect(everyinfraHashtag.body({ topic: "homecafe" })).toEqual({
      hashtag: "homecafe",
      results_type: "reels",
      limit: 8,
    });
    expect(everyinfraSearch.body(topic)).toEqual({ keyword: "ai agents", limit: 20 });
    expect(everyinfraUserPosts.body({ handle: "a", limit: 30 })).toEqual({
      username: "a",
      limit: 12,
    });
    expect(crawl4aiUserTweets.body({ handle: "a", limit: 99 })).toEqual({
      username: "a",
      limit: 40,
    });
    expect(sftPosts.body({ handle: "a", limit: 99 })).toEqual({ handle: "a", limit: 36 });
    expect(anyapiUserPosts.body(user)).toEqual({ handle: "june_demo", max_cost_usd: 0.001 });
    expect(anyapiSearch.body(topic)).toEqual({
      query: "ai agents",
      queryType: "Top",
      max_cost_usd: 0.001,
    });
    expect(anyapiHashtagTop.body({ topic: "homecafe" })).toEqual({
      hashtag: "homecafe",
      max_cost_usd: 0.002,
    });
  });
});

describe("anyapi /twitter.user_posts", () => {
  it("normalizes tweets, reposts and thread replies", () => {
    const list = posts(anyapiUserPosts.normalize(anyapiUserPostsFx, user));
    expect(list).toHaveLength(4);
    const [pinned, question, repost, reply] = list;
    expect(pinned).toMatchObject({
      platform: "x",
      id: "1900000000000000001",
      author: "june_demo",
      kind: "post",
      postedAt: new Date(1796536000 * 1000).toISOString(),
      metrics: { likes: 412, comments: 37, shares: 60, views: 30210 },
    });
    expect(question?.metrics.comments).toBe(54);
    expect(repost?.kind).toBe("repost");
    expect(repost?.author).toBe("june_demo");
    expect(repost?.metrics.views).toBeNull();
    expect(repost?.url).toBe("https://x.com/june_demo/status/1900000000000000003");
    expect(reply?.kind).toBe("reply");
  });

  it("reports a missing account", () => {
    expect(
      anyapiUserPosts.normalize({ found: false, reason: "not_found", data: null }, user),
    ).toEqual({ status: "not_found" });
  });

  it("flags an unknown shape so the chain falls back", () => {
    expect(anyapiUserPosts.normalize({ something: "else" }, user)).toEqual({
      status: "unrecognized",
    });
    expect(anyapiUserPosts.normalize(null, user)).toEqual({ status: "unrecognized" });
  });
});

describe("crawl4ai /x/user-tweets", () => {
  it("normalizes rows, with no views", () => {
    const list = posts(crawl4aiUserTweets.normalize(crawl4aiFx, user));
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({
      id: "1900000000000000010",
      author: "june_demo",
      postedAt: "2026-12-07T20:31:23.000Z",
      kind: "post",
      metrics: { likes: 327, comments: 60, shares: 79, views: null },
    });
    expect(list[1]?.kind).toBe("repost");
  });

  it("also reads a bare array", () => {
    expect(posts(crawl4aiUserTweets.normalize(crawl4aiFx.rows, user))).toHaveLength(2);
  });
});

describe("anyapi /twitter.search", () => {
  it("normalizes items", () => {
    const list = posts(anyapiSearch.normalize(anyapiSearchFx, topic));
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({
      author: "creator_one",
      metrics: { likes: 2605, comments: 131, shares: 229, views: 383868 },
    });
    expect(list[1]?.metrics.views).toBeNull();
    expect(list[1]?.url).toBe("https://x.com/creator_two/status/1900000000000000021");
  });

  it("treats found:false as no results", () => {
    expect(anyapiSearch.normalize({ found: false, data: null }, topic)).toEqual({
      status: "ok",
      posts: [],
    });
  });
});

describe("everyinfra /twitter/search", () => {
  it("normalizes results and X's legacy date format", () => {
    const list = posts(everyinfraSearch.normalize(everyinfraSearchFx, topic));
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({
      author: "creator_three",
      postedAt: "2026-09-25T14:25:51.000Z",
      metrics: { likes: 1200, comments: 45, shares: 85, views: 99000 },
    });
    expect(list[1]?.metrics).toEqual({ likes: 0, comments: 2, shares: 10, views: null });
  });
});

describe("sft /free/instagram/posts", () => {
  it("normalizes posts, using the shortcode as id, and drops undated posts", () => {
    const list = posts(sftPosts.normalize(sftFx, user));
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({
      platform: "instagram",
      id: "DemoReel001",
      kind: "reel",
      metrics: { likes: 2400, comments: 88, shares: 0, views: 51000 },
    });
    expect(list[1]?.kind).toBe("carousel");
  });

  it("also reads a bare array or a data[] envelope", () => {
    expect(posts(sftPosts.normalize(sftFx.posts, user))).toHaveLength(2);
    expect(posts(sftPosts.normalize({ data: sftFx.posts }, user))).toHaveLength(2);
  });
});

describe("everyinfra /instagram/user_posts", () => {
  it("normalizes reels and carousels", () => {
    const list = posts(everyinfraUserPosts.normalize(everyinfraUserPostsFx, user));
    expect(list.map((p) => [p.id, p.kind])).toEqual([
      ["DemoReel101", "reel"],
      ["DemoCarousel102", "carousel"],
    ]);
    expect(list[0]?.metrics).toEqual({ likes: 95068, comments: 1335, shares: 210, views: 3956303 });
    expect(list[1]?.metrics.views).toBeNull();
  });
});

describe("everyinfra /instagram/hashtag", () => {
  it("normalizes hashtag results", () => {
    const list = posts(everyinfraHashtag.normalize(everyinfraHashtagFx, { topic: "homecafe" }));
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ author: "creator_five", kind: "reel" });
    expect(list[1]?.kind).toBe("image");
  });
});

describe("anyapi /instagram.hashtag_top_posts", () => {
  it("normalizes top posts", () => {
    const list = posts(anyapiHashtagTop.normalize(anyapiHashtagFx, { topic: "homecafe" }));
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({
      id: "DemoTop301",
      author: "creator_seven",
      text: "Espresso basics #homecafe",
      kind: "reel",
      metrics: { likes: 15000, comments: 300, shares: 0, views: 400000 },
    });
    expect(list[1]?.kind).toBe("carousel");
  });
});

describe("topic cleaning", () => {
  it("removes search operators from keywords", () => {
    expect(cleanKeyword('  AI "agents" from:someone -spam (x)  ')).toBe(
      "AI agents from someone spam x",
    );
  });

  it("normalizes hashtags", () => {
    expect(cleanHashtag("#HomeCafe!")).toBe("homecafe");
    expect(cleanHashtag("##")).toBe("");
  });

  it("builds a day-stable X query", () => {
    const a = xTrendQuery("ai agents", Date.parse("2026-12-20T01:00:00Z"));
    const b = xTrendQuery("ai agents", Date.parse("2026-12-20T23:00:00Z"));
    expect(a).toBe(b);
    expect(a).toBe(
      `ai agents min_faves:20 -filter:replies -filter:retweets -giveaway since_time:${Date.parse("2026-12-13T00:00:00Z") / 1000}`,
    );
  });
});
