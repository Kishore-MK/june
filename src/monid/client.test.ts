/**
 * monidFor against the real Postgres schema (JUNE_DB=june_monid locally, the CI service in CI),
 * with a scripted fetch. Skipped when DATABASE_URL is not set.
 */
import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Post, Trend } from "@/core/contracts";
import type { Db } from "@/db/client";
import * as schema from "@/db/schema";
import { createMonidClient, idempotencyKey } from "./client";
import anyapiHashtagFx from "./fixtures/anyapi_instagram.hashtag_top_posts.json";
import anyapiSearchFx from "./fixtures/anyapi_twitter.search.json";
import anyapiUserPostsFx from "./fixtures/anyapi_twitter.user_posts.json";
import crawl4aiFx from "./fixtures/crawl4ai_x_user-tweets.json";
import sftFx from "./fixtures/sft_free_instagram_posts.json";
import { cacheKey, canonicalJson, recordCall, spentTodayUsd } from "./store";
import { FAKE_KEY, fakeClock, json, type Recorded, scriptedFetch } from "./testing";

const url = process.env.DATABASE_URL;

function completed(output: unknown, cost: number, runId = `run_${randomUUID().slice(0, 8)}`) {
  return {
    runId,
    provider: "p",
    endpoint: "/e",
    status: "COMPLETED",
    providerResponse: { httpStatus: 200 },
    price: {},
    cost: { value: cost, currency: "USD" },
    output,
    createdAt: "2026-12-20T10:00:00Z",
  };
}

const runBody = (r: Recorded) =>
  r.body as { provider: string; endpoint: string; input: { body: Record<string, unknown> } };

describe("cache keys", () => {
  it("hash the canonical input, whatever the key order", () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { z: 1, y: 2 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[1,{"y":2,"z":1}]},"b":1}',
    );
    expect(cacheKey("anyapi", "/twitter.search", { query: "q", queryType: "Top" })).toBe(
      cacheKey("anyapi", "/twitter.search", { queryType: "Top", query: "q" }),
    );
    expect(cacheKey("anyapi", "/a", { x: 1 })).not.toBe(cacheKey("anyapi", "/b", { x: 1 }));
    expect(cacheKey("anyapi", "/a", { x: 1 })).toMatch(/^[0-9a-f]{64}$/);
  });

  it("idempotency keys are stable within 10 minutes and printable", () => {
    const spec = { provider: "sft", endpoint: "/free/instagram/posts", maxCost: 0 };
    const t = Date.parse("2026-12-20T10:00:00Z");
    const a = idempotencyKey("c1", spec, { handle: "a" }, t);
    expect(idempotencyKey("c1", spec, { handle: "a" }, t + 9 * 60_000)).toBe(a);
    expect(idempotencyKey("c1", spec, { handle: "a" }, t + 10 * 60_000)).not.toBe(a);
    expect(idempotencyKey("c2", spec, { handle: "a" }, t)).not.toBe(a);
    expect(a).toMatch(/^[\x20-\x7e]{1,255}$/);
  });
});

describe.skipIf(!url)("monidFor with Postgres", () => {
  let sql: ReturnType<typeof postgres>;
  let db: Db;
  let creatorId: string;

  beforeAll(() => {
    sql = postgres(url ?? "", { max: 2, onnotice: () => {} });
    db = drizzle(sql, { schema });
  });

  afterAll(async () => {
    await db.delete(schema.monidCache);
    await sql.end();
  });

  beforeEach(async () => {
    const [row] = await db
      .insert(schema.creators)
      .values({ monidKeyEnc: "v1:test", monidKeyHint: "0000", monidKeyLookup: randomUUID() })
      .returning({ id: schema.creators.id });
    creatorId = row?.id ?? "";
    // Cached entries from earlier tests or runs must not leak into this one.
    await db.delete(schema.monidCache);
  });

  afterEach(async () => {
    await db.delete(schema.creators).where(eq(schema.creators.id, creatorId));
  });

  const ledger = () =>
    db
      .select()
      .from(schema.monidCalls)
      .where(eq(schema.monidCalls.creatorId, creatorId))
      .orderBy(asc(schema.monidCalls.createdAt), asc(schema.monidCalls.endpoint));

  const handle = () => `t_${randomUUID().slice(0, 8)}`;

  it("runs on a cache miss, then serves the cache, with one ledger row each", async () => {
    const clock = fakeClock();
    const { fetch, calls } = scriptedFetch([
      json(200, completed(anyapiUserPostsFx, 0.0003, "run_x1")),
    ]);
    const client = createMonidClient(
      { creatorId, apiKey: FAKE_KEY },
      { db, fetch, now: clock.now, sleep: clock.sleep },
    );
    const h = handle();

    const first = await client.userPosts("x", h);
    expect(first.warning).toBeUndefined();
    expect(first.posts.map((p) => p.id)).toEqual([
      "1900000000000000004",
      "1900000000000000002",
      "1900000000000000001",
    ]);
    for (const p of first.posts) Post.parse(p);
    expect(runBody(calls[0] as Recorded)).toEqual({
      provider: "anyapi",
      endpoint: "/twitter.user_posts",
      input: { body: { handle: h, max_cost_usd: 0.001 } },
      maxCost: 0.001,
    });

    clock.advance(5 * 60_000);
    const second = await client.userPosts("x", h);
    expect(second.posts).toEqual(first.posts);
    expect(calls).toHaveLength(1);

    const rows = await ledger();
    expect(rows.map((r) => [r.provider, r.status, r.runId, r.costUsd, r.cached])).toEqual([
      ["anyapi", "COMPLETED", "run_x1", "0.000300", false],
      ["anyapi", "CACHED", null, "0.000000", true],
    ]);
    expect(await client.spentTodayUsd()).toBe(0.0003);

    const stored = await db
      .select()
      .from(schema.posts)
      .where(eq(schema.posts.creatorId, creatorId));
    expect(stored).toHaveLength(3);
  });

  it("refetches after the 1-hour TTL and updates posts in place (ON CONFLICT DO UPDATE)", async () => {
    const clock = fakeClock();
    const bumped = structuredClone(anyapiUserPostsFx);
    const tweet = bumped.data.tweets[1];
    if (tweet) tweet.likes = 5000;
    const { fetch, calls } = scriptedFetch([
      json(200, completed(anyapiUserPostsFx, 0.0003)),
      json(200, completed(bumped, 0.0003)),
    ]);
    const client = createMonidClient(
      { creatorId, apiKey: FAKE_KEY },
      { db, fetch, now: clock.now, sleep: clock.sleep },
    );
    const h = handle();
    await client.userPosts("x", h);
    clock.advance(61 * 60_000);
    await client.userPosts("x", h);
    expect(calls).toHaveLength(2);

    const stored = await db
      .select()
      .from(schema.posts)
      .where(
        and(eq(schema.posts.creatorId, creatorId), eq(schema.posts.postId, "1900000000000000002")),
      );
    expect(stored).toHaveLength(1);
    expect(stored[0]?.metrics.likes).toBe(5000);
    expect(stored[0]?.fetchedAt.toISOString()).toBe(new Date(clock.now()).toISOString());
    expect(await client.spentTodayUsd()).toBe(0.0006);
  });

  it("falls back to the next endpoint on 410 ENDPOINT_RETIRED", async () => {
    const clock = fakeClock();
    const { fetch, calls } = scriptedFetch([
      json(410, {
        code: 410,
        message: "retired",
        errorCode: "ENDPOINT_RETIRED",
        deprecation: { target: "anyapi#twitter.user_posts", message: "gone" },
      }),
      json(200, completed(crawl4aiFx, 0.00013, "run_c1")),
    ]);
    const client = createMonidClient(
      { creatorId, apiKey: FAKE_KEY },
      { db, fetch, now: clock.now, sleep: clock.sleep },
    );
    const h = handle();
    const res = await client.userPosts("x", h);
    expect(res.warning).toBeUndefined();
    expect(res.posts.map((p) => p.id)).toEqual(["1900000000000000010"]);
    expect(res.posts[0]?.author).toBe(h);
    expect(calls.map((c) => runBody(c).endpoint)).toEqual([
      "/twitter.user_posts",
      "/x/user-tweets",
    ]);
    expect(runBody(calls[1] as Recorded).input.body).toEqual({ username: h, limit: 20 });
    expect(calls[0]?.headers["idempotency-key"]).not.toBe(calls[1]?.headers["idempotency-key"]);

    const rows = await ledger();
    expect(rows.map((r) => [r.endpoint, r.status, r.costUsd])).toEqual([
      ["/twitter.user_posts", "ENDPOINT_RETIRED", "0.000000"],
      ["/x/user-tweets", "COMPLETED", "0.000130"],
    ]);
  });

  it("falls back when the primary's output has an unknown shape", async () => {
    const clock = fakeClock();
    const { fetch, calls } = scriptedFetch([
      json(200, completed({ unexpected: true }, 0.0003)),
      json(200, completed(crawl4aiFx, 0.00013)),
    ]);
    const client = createMonidClient(
      { creatorId, apiKey: FAKE_KEY },
      { db, fetch, now: clock.now, sleep: clock.sleep },
    );
    const res = await client.userPosts("x", handle());
    expect(res.posts).toHaveLength(1);
    expect(calls).toHaveLength(2);
  });

  it("stops and warns when the wallet is empty (402)", async () => {
    const clock = fakeClock();
    const { fetch, calls } = scriptedFetch([
      json(402, { code: 402, message: "low", errorCode: "WALLET_INSUFFICIENT_FUNDS" }),
    ]);
    const client = createMonidClient(
      { creatorId, apiKey: FAKE_KEY },
      { db, fetch, now: clock.now, sleep: clock.sleep },
    );
    const res = await client.userPosts("x", handle());
    expect(res).toEqual({
      posts: [],
      warning: "Your Monid credit ran out (top up at app.monid.ai)",
    });
    expect(calls).toHaveLength(1);
  });

  it("warns on a revoked key (401) without trying the fallback", async () => {
    const clock = fakeClock();
    const { fetch, calls } = scriptedFetch([
      json(401, { code: 401, message: "no", errorCode: "UNAUTHENTICATED" }),
    ]);
    const client = createMonidClient(
      { creatorId, apiKey: FAKE_KEY },
      { db, fetch, now: clock.now, sleep: clock.sleep },
    );
    const res = await client.userPosts("instagram", handle());
    expect(res.warning).toBe(
      "Monid stopped accepting June's sign-in; reconnect Monid in the June dashboard",
    );
    expect(calls).toHaveLength(1);
  });

  it("reports a missing account without paying for the fallback", async () => {
    const clock = fakeClock();
    const { fetch, calls } = scriptedFetch([
      json(404, { ...completed(null, 0), providerResponse: { httpStatus: 404 } }),
    ]);
    const client = createMonidClient(
      { creatorId, apiKey: FAKE_KEY },
      { db, fetch, now: clock.now, sleep: clock.sleep },
    );
    const res = await client.userPosts("instagram", handle());
    expect(res.warning).toBe("instagram: that account wasn't found or is private");
    expect(calls).toHaveLength(1);
  });

  it("leaves a slow free Instagram run pending, then resumes it with the same idempotency key", async () => {
    const clock = fakeClock();
    let phase: "slow" | "done" = "slow";
    const accepted = {
      runId: "run_ig",
      provider: "sft",
      endpoint: "/free/instagram/posts",
      status: "RUNNING",
      price: {},
      createdAt: "x",
    };
    const { fetch, calls } = scriptedFetch([
      (r) => {
        if (phase === "done") return json(200, completed(sftFx, 0, "run_ig"));
        return r.method === "POST" ? json(202, accepted) : json(200, accepted);
      },
    ]);
    const client = createMonidClient(
      { creatorId, apiKey: FAKE_KEY },
      { db, fetch, now: clock.now, sleep: clock.sleep, deadlineMs: 8_000 },
    );
    const h = handle();

    const first = await client.userPosts("instagram", h);
    expect(first.posts).toEqual([]);
    expect(first.warning).toMatch(/^instagram: your posts are still loading/);
    const posts = calls.filter((c) => c.method === "POST");
    expect(posts).toHaveLength(1);
    expect(runBody(posts[0] as Recorded)).toMatchObject({
      provider: "sft",
      endpoint: "/free/instagram/posts",
      input: { body: { handle: h, limit: 12 } },
      maxCost: 0,
    });

    phase = "done";
    clock.advance(30_000);
    const second = await client.userPosts("instagram", h);
    expect(second.warning).toBeUndefined();
    expect(second.posts.map((p) => p.id)).toEqual(["DemoReel001", "DemoPost002"]);
    const allPosts = calls.filter((c) => c.method === "POST");
    expect(allPosts).toHaveLength(2);
    expect(allPosts[1]?.headers["idempotency-key"]).toBe(allPosts[0]?.headers["idempotency-key"]);

    const rows = await ledger();
    expect(rows.map((r) => [r.status, r.runId, r.costUsd])).toEqual([
      ["RUNNING", "run_ig", "0.000000"],
      ["COMPLETED", "run_ig", "0.000000"],
    ]);
  });

  it("ranks X trends by heat, keeping every topic represented", async () => {
    const clock = fakeClock();
    const nowS = clock.now() / 1000;
    const topicB = {
      found: true,
      data: {
        nextCursor: null,
        items: [
          {
            id: "1900000000000000098",
            text: "b1",
            createdUtc: nowS - 3600,
            likeCount: 10000,
            authorUsername: "creator_b",
          },
          {
            id: "1900000000000000099",
            text: "b2",
            createdUtc: nowS - 3600,
            likeCount: 5000,
            authorUsername: "creator_b",
          },
        ],
      },
    };
    const { fetch, calls } = scriptedFetch([
      (r) => {
        const q = String(runBody(r).input.body.query);
        return json(200, completed(q.startsWith("cats") ? topicB : anyapiSearchFx, 0.0004));
      },
    ]);
    const client = createMonidClient(
      { creatorId, apiKey: FAKE_KEY },
      { db, fetch, now: clock.now, sleep: clock.sleep },
    );
    const res = await client.trends("x", ["ai agents", "cats", "third topic is dropped"], {
      limit: 2,
    });

    expect(calls).toHaveLength(2);
    expect(runBody(calls[0] as Recorded).input.body.query).toMatch(
      /^ai agents min_faves:20 -filter:replies -filter:retweets -giveaway since_time:\d+$/,
    );
    expect(res.warning).toBeUndefined();
    expect(res.trends.map((t) => [t.topic, t.example.id])).toEqual([
      ["cats", "1900000000000000098"],
      ["ai agents", "1900000000000000020"],
    ]);
    for (const t of res.trends) Trend.parse(t);
    expect(res.trends[0]?.heat).toBeGreaterThan(res.trends[1]?.heat ?? Infinity);
    expect(await client.spentTodayUsd()).toBe(0.0008);
  });

  it("labels Instagram trends with the hashtag and caps the per-hashtag results", async () => {
    const clock = fakeClock();
    const { fetch, calls } = scriptedFetch([json(200, completed(anyapiHashtagFx, 0.00188))]);
    const client = createMonidClient(
      { creatorId, apiKey: FAKE_KEY },
      { db, fetch, now: clock.now, sleep: clock.sleep },
    );
    const res = await client.trends("instagram", ["#HomeCafe"]);
    expect(runBody(calls[0] as Recorded)).toMatchObject({
      provider: "anyapi",
      endpoint: "/instagram.hashtag_top_posts",
      input: { body: { hashtag: "homecafe", max_cost_usd: 0.002 } },
      maxCost: 0.002,
    });
    expect(res.trends.map((t) => t.topic)).toEqual(["#homecafe", "#homecafe"]);
    expect(res.trends[0]?.example.id).toBe("DemoTop301");
  });

  it("drops the creator's own posts and giveaways from trends", async () => {
    const clock = fakeClock();
    const nowS = clock.now() / 1000;
    const item = (id: string, text: string, authorUsername: string) => ({
      id,
      text,
      createdUtc: nowS - 3600,
      likeCount: 1000,
      authorUsername,
    });
    const { fetch } = scriptedFetch([
      json(
        200,
        completed(
          {
            found: true,
            data: {
              nextCursor: null,
              items: [
                item("1900000000000000201", "My new video is up", "Creator_Me"),
                item("1900000000000000202", "CHRISTMAS GIVEAWAY! RT & follow to win", "spam"),
                item("1900000000000000203", "#CONCOURS Gagnez un smartphone", "spam_fr"),
                item("1900000000000000204", "Phones got boring this year", "someone"),
              ],
            },
          },
          0.0007,
        ),
      ),
    ]);
    const client = createMonidClient(
      { creatorId, apiKey: FAKE_KEY },
      { db, fetch, now: clock.now, sleep: clock.sleep },
    );
    const res = await client.trends("x", ["phones"], { excludeAuthor: "@creator_me" });
    expect(res.trends.map((t) => t.example.id)).toEqual(["1900000000000000204"]);
  });

  it("returns a warning when every trend endpoint fails", async () => {
    const clock = fakeClock();
    const { fetch, calls } = scriptedFetch([
      json(500, { code: 500, message: "x", errorCode: "INTERNAL_ERROR" }),
    ]);
    const client = createMonidClient(
      { creatorId, apiKey: FAKE_KEY },
      { db, fetch, now: clock.now, sleep: clock.sleep },
    );
    const res = await client.trends("x", ["ai agents"]);
    expect(res).toEqual({ trends: [], warning: "x: couldn't fetch trends from Monid right now" });
    expect(calls).toHaveLength(2);
  });

  it("rejects a malformed handle without calling Monid", async () => {
    const { fetch, calls } = scriptedFetch([json(200, {})]);
    const client = createMonidClient({ creatorId, apiKey: FAKE_KEY }, { db, fetch });
    const res = await client.userPosts("x", "not a handle!");
    expect(res.posts).toEqual([]);
    expect(res.warning).toMatch(/^x: that handle doesn't look right/);
    expect(calls).toHaveLength(0);
  });

  it("counts a replayed run once and only today's spend", async () => {
    const now = Date.parse("2026-12-20T10:00:00Z");
    const row = {
      creatorId,
      provider: "anyapi",
      endpoint: "/twitter.search",
      status: "COMPLETED",
      runId: "run_dup",
      costUsd: 0.0004,
      cached: false,
    };
    await recordCall(db, row, now);
    await recordCall(db, row, now + 1000);
    await recordCall(db, { ...row, runId: "run_old", costUsd: 1 }, now - 86_400_000);
    expect(await spentTodayUsd(db, creatorId, now)).toBe(0.0004);
    expect((await ledger()).filter((r) => r.runId === "run_dup")).toHaveLength(1);
  });
});
