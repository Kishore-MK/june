/**
 * Every adapter against a trimmed copy of a real Monid response (fixtures/real/, captured
 * 2026-12-21). The hand-written fixtures in fixtures/ test edge cases; these prove the readers match
 * what Monid actually returns.
 */
import { describe, expect, it } from "vitest";
import { Post } from "@/core/contracts";
import {
  anyapiHashtagTop,
  anyapiSearch,
  anyapiUserPosts,
  crawl4aiUserTweets,
  type EndpointSpec,
  everyinfraHashtag,
  everyinfraSearch,
  everyinfraUserPosts,
  sftPosts,
} from "./adapters";
import anyapiHashtag from "./fixtures/real/anyapi_instagram.hashtag_top_posts.json";
import anyapiSearchReal from "./fixtures/real/anyapi_twitter.search.json";
import anyapiUser from "./fixtures/real/anyapi_twitter.user_posts.json";
import crawl4ai from "./fixtures/real/crawl4ai_x_user-tweets.json";
import everyinfraHashtagReal from "./fixtures/real/everyinfra_instagram_hashtag.json";
import everyinfraUser from "./fixtures/real/everyinfra_instagram_user_posts.json";
import everyinfraSearchDegraded from "./fixtures/real/everyinfra_twitter_search.degraded.json";
import everyinfraSearchReal from "./fixtures/real/everyinfra_twitter_search.json";
import sft from "./fixtures/real/sft_free_instagram_posts.json";

const user = { handle: "creator_1", limit: 12 };
const topic = { topic: "productivity" };

const cases: [string, EndpointSpec<never>, unknown, unknown][] = [
  ["anyapi /twitter.user_posts", anyapiUserPosts as EndpointSpec<never>, anyapiUser, user],
  ["crawl4ai /x/user-tweets", crawl4aiUserTweets as EndpointSpec<never>, crawl4ai, user],
  ["anyapi /twitter.search", anyapiSearch as EndpointSpec<never>, anyapiSearchReal, topic],
  [
    "everyinfra /twitter/search",
    everyinfraSearch as EndpointSpec<never>,
    everyinfraSearchReal,
    topic,
  ],
  ["sft /free/instagram/posts", sftPosts as EndpointSpec<never>, sft, user],
  [
    "everyinfra /instagram/user_posts",
    everyinfraUserPosts as EndpointSpec<never>,
    everyinfraUser,
    user,
  ],
  [
    "everyinfra /instagram/hashtag",
    everyinfraHashtag as EndpointSpec<never>,
    everyinfraHashtagReal,
    topic,
  ],
  [
    "anyapi /instagram.hashtag_top_posts",
    anyapiHashtagTop as EndpointSpec<never>,
    anyapiHashtag,
    topic,
  ],
];

describe("real Monid responses", () => {
  it.each(cases)("%s: every row becomes a valid post", (_name, spec, fixture, args) => {
    const n = spec.normalize(fixture, args as never);
    expect(n.status).toBe("ok");
    if (n.status !== "ok") return;
    expect(n.posts).toHaveLength(3);
    for (const p of n.posts) {
      expect(() => Post.parse(p)).not.toThrow();
      expect(p.text.length).toBeGreaterThan(0);
      expect(p.metrics.likes).toBeGreaterThan(0);
      expect(Number.isNaN(Date.parse(p.postedAt))).toBe(false);
    }
  });

  it("reads the creator's handle from sft's author object", () => {
    const n = sftPosts.normalize(sft, { handle: "someone_else", limit: 12 });
    expect(n.status === "ok" && n.posts.every((p) => p.author === "creator_1")).toBe(true);
  });

  it("falls back when everyinfra search returns rows with no text, likes or date", () => {
    expect(everyinfraSearch.normalize(everyinfraSearchDegraded, topic)).toEqual({
      status: "unrecognized",
    });
  });

  it("sends AnyAPI its own cost cap, equal to Monid's maxCost", () => {
    for (const spec of [anyapiUserPosts, anyapiSearch, anyapiHashtagTop] as EndpointSpec<never>[]) {
      const body = spec.body({ handle: "a", limit: 1, topic: "a" } as never);
      expect(body.max_cost_usd).toBe(spec.maxCost);
    }
  });
});
