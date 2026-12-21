import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { type Post, ProfileStats, TodayOutput, type VoiceProfile } from "@/core/contracts";
import { creators, drafts, rules, voiceProfiles } from "@/db/schema";
import { dayAt, makePost, questionWinsFixture } from "@/learn/__fixtures__/posts";
import {
  cleanupCreators,
  closeDb,
  FAKE_KEY,
  fakeMonid,
  hasDb,
  makeCreator,
  makeCtx,
  testDb,
  trend,
} from "./__fixtures__/harness";
import { RECONNECT, type ToolResult } from "./ctx";
import { fitToday, jsonSize } from "./tools/budget";
import { buildNext, NEXT_MAX } from "./tools/next";
import { juneRemember } from "./tools/remember";
import { juneShow } from "./tools/show";
import { juneToday, redact, trendSummaries } from "./tools/today";

const VOICE: VoiceProfile = {
  summary: "Indie developer who ships small tools and writes plainly about building in public.",
  niche: "indie dev tools",
  tone: ["plain", "curious"],
  do: ["share concrete numbers"],
  dont: ["hype"],
  keywords: ["indie hackers", "dev tools", "build in public"],
  hashtags: ["buildinpublic", "indiehacker", "devtools"],
};

function success<T>(r: ToolResult<T>): T {
  if (r.isError) throw new Error(`expected success, got: ${r.content[0]?.text}`);
  return r.structuredContent;
}

function errorText<T>(r: ToolResult<T>): string {
  if (!r.isError) throw new Error("expected an error result");
  return r.content[0]?.text ?? "";
}

describe("next (harness prompt)", () => {
  it("stays under 600 characters in every combination", () => {
    for (let mask = 0; mask < 1024; mask++) {
      const b = (i: number) => Boolean(mask & (1 << i));
      const text = buildNext({
        hasHandles: b(0),
        needsVoice: b(1),
        hasRecent: b(2),
        hasTrends: b(3),
        hasObservation: b(4),
        postedFromJune: b(5) ? 3 : 0,
        hasFocus: b(6),
        hasOnboarding: b(7),
        platforms: { x: b(8), instagram: b(9) },
      });
      expect(text.length).toBeLessThanOrEqual(NEXT_MAX);
      expect(text.endsWith("…")).toBe(false);
    }
  });

  it("asks only for the platforms the creator has, and Instagram always as a Reel", () => {
    const base = {
      hasHandles: true,
      needsVoice: false,
      hasRecent: true,
      hasTrends: true,
      hasObservation: false,
      postedFromJune: 0,
      hasFocus: false,
    };
    const xOnly = buildNext({ ...base, platforms: { x: true, instagram: false } });
    expect(xOnly).toContain("X only");
    expect(xOnly).toContain("≤ 280");
    expect(xOnly).toContain("no `reel`");
    const igOnly = buildNext({ ...base, platforms: { x: false, instagram: true } });
    expect(igOnly).toContain("Instagram only");
    expect(igOnly).toContain("Reel");
    expect(igOnly).toContain("no `xText`");
    expect(igOnly).not.toContain("≤ 280");
    const both = buildNext({ ...base, platforms: { x: true, instagram: true } });
    expect(both).toContain("xText");
    expect(both).toContain("`reel`");
    expect(both).toContain("never a caption alone");
  });

  it("asks for a voice profile on first visit and for drafts otherwise", () => {
    const base = {
      hasHandles: true,
      hasRecent: true,
      hasTrends: true,
      hasObservation: true,
      postedFromJune: 0,
      hasFocus: false,
      platforms: { x: true, instagram: true },
    };
    const first = buildNext({ ...base, needsVoice: true });
    expect(first).toContain("VoiceProfile");
    expect(first).toContain("june_remember");
    expect(first).toContain("june_show");
    const usual = buildNext({ ...base, needsVoice: false });
    expect(usual).toMatch(/^Write 3 drafts/);
    expect(usual).toContain("`trends`");
    expect(usual).toContain("ruleProposal");
    expect(usual).toContain("≤ 280");
    expect(usual).toContain("≤ 5 hashtags");
  });
});

describe("redact", () => {
  it("removes the creator's key and bearer tokens from provider messages", () => {
    expect(redact(`bad key ${FAKE_KEY} rejected`, FAKE_KEY)).toBe("bad key [redacted] rejected");
    expect(redact("Authorization: Bearer abc.def", FAKE_KEY)).toBe(
      "Authorization: Bearer [redacted]",
    );
  });
});

describe("trendSummaries", () => {
  it("lets topics take turns and drops duplicate examples", () => {
    const ex = (id: string) => makePost({ id, text: `example ${id}` });
    const out = trendSummaries(
      [
        trend("x", "ai agents", 90, ex("a1")),
        trend("x", "ai agents", 80, ex("a2")),
        trend("x", "ai agents", 70, ex("a3")),
        trend("x", "dev tools", 10, ex("d1")),
        trend("x", "dev tools", 9, ex("a1")),
      ],
      3,
    );
    expect(out.map((t) => t.topic)).toEqual(["ai agents", "ai agents", "dev tools"]);
  });
});

describe.skipIf(!hasDb)("june_today", () => {
  const db = testDb();
  afterAll(async () => {
    await cleanupCreators(db);
    await closeDb();
  });

  it("asks for a voice profile on first visit, with posts to learn from", async () => {
    const creator = await makeCreator(db);
    const monid = fakeMonid({ x: questionWinsFixture() });
    const res = await juneToday(makeCtx(db, creator, { monidFor: monid.monidFor }), {});
    const out = success(res);
    expect(() => TodayOutput.parse(out)).not.toThrow();
    expect(out.needsVoice).toBe(true);
    expect(out.voice).toBeNull();
    expect(out.recent).toHaveLength(12);
    expect(out.trends).toEqual([]);
    expect(out.observation?.key).toBe("x:ends_with_question");
    expect(out.next).toContain("VoiceProfile");
    expect(out.creator).toEqual({ x: "demo_x", instagram: "demo_ig" });
    // No voice yet → no trend searches (they need voice keywords).
    expect(monid.client.trends).not.toHaveBeenCalled();
    expect(monid.monidFor).toHaveBeenCalledWith({ creatorId: creator.id, apiKey: FAKE_KEY });
    // The model-facing text mirrors structuredContent and never carries the key.
    if (res.isError) throw new Error("unexpected");
    expect(JSON.parse(res.content[0]?.text ?? "")).toEqual(out);
    expect(res.content[0]?.text).not.toContain(FAKE_KEY);
  });

  it("returns voice, newest rules and trends for a returning creator", async () => {
    const creator = await makeCreator(db);
    await db.insert(voiceProfiles).values({ creatorId: creator.id, profile: VOICE });
    for (let i = 0; i < 10; i++) {
      await db.insert(rules).values({
        creatorId: creator.id,
        text: `Rule ${i}`,
        status: "active",
        decidedAt: new Date(Date.UTC(2026, 11, 1 + i)),
      });
    }
    await db.insert(rules).values({ creatorId: creator.id, text: "Gone", status: "removed" });
    const example = makePost({ text: "Everyone is building agents this week.", likes: 900 });
    const monid = fakeMonid({
      x: questionWinsFixture(),
      xTrends: [trend("x", "indie hackers", 50, example)],
      igTrends: [
        trend("instagram", "buildinpublic", 70, makePost({ platform: "instagram", text: "Reel" })),
      ],
      spent: 0.0123456,
    });
    const out = success(await juneToday(makeCtx(db, creator, { monidFor: monid.monidFor }), {}));
    expect(out.needsVoice).toBe(false);
    expect(out.voice).toEqual(VOICE);
    expect(out.rules).toHaveLength(8);
    expect(out.rules[0]?.text).toBe("Rule 9");
    expect(out.rules.map((r) => r.text)).not.toContain("Gone");
    expect(out.trends.map((t) => t.topic)).toEqual(["buildinpublic", "indie hackers"]);
    expect(out.spentTodayUsd).toBe(0.0123);
    expect(out.next).toMatch(/^Write 3 drafts/);
    // plans/06: at most 2 searches per platform.
    // The creator's own posts are never trends.
    expect(monid.client.trends).toHaveBeenCalledWith("x", ["indie hackers", "dev tools"], {
      limit: 8,
      excludeAuthor: "demo_x",
    });
    expect(monid.client.trends).toHaveBeenCalledWith(
      "instagram",
      ["buildinpublic", "indiehacker"],
      { limit: 8, excludeAuthor: "demo_ig" },
    );
  });

  it("turns a failing platform into a warning and keeps the rest", async () => {
    const creator = await makeCreator(db);
    const monid = fakeMonid({
      x: questionWinsFixture(),
      instagram: new Error(`401 from provider for key ${FAKE_KEY}`),
      warnings: { x: "showing cached posts" },
    });
    const out = success(await juneToday(makeCtx(db, creator, { monidFor: monid.monidFor }), {}));
    expect(out.recent.length).toBeGreaterThan(0);
    expect(out.warnings).toEqual([
      "x: showing cached posts",
      "instagram: 401 from provider for key [redacted]",
    ]);
    expect(JSON.stringify(out)).not.toContain(FAKE_KEY);
  });

  it("does not repeat the platform when the Monid warning already names it", async () => {
    const creator = await makeCreator(db);
    const monid = fakeMonid({
      x: questionWinsFixture(),
      instagram: questionWinsFixture(),
      warnings: { x: "x: that account wasn't found or is private" },
    });
    const out = success(await juneToday(makeCtx(db, creator, { monidFor: monid.monidFor }), {}));
    expect(out.warnings).toEqual(["x: that account wasn't found or is private"]);
  });

  it("still answers when the Monid client cannot be created", async () => {
    const creator = await makeCreator(db);
    await db.insert(voiceProfiles).values({ creatorId: creator.id, profile: VOICE });
    const ctx = makeCtx(db, creator, {
      monidFor: () => {
        throw new Error("Monid is down");
      },
    });
    const out = success(await juneToday(ctx, {}));
    expect(out.voice).toEqual(VOICE);
    expect(out.warnings).toEqual(["monid: Monid is down"]);
    expect(out.recent).toEqual([]);
  });

  it("asks for handles when the creator has none, without calling Monid", async () => {
    const creator = await makeCreator(db, { xHandle: null, igHandle: null });
    const monid = fakeMonid();
    const out = success(await juneToday(makeCtx(db, creator, { monidFor: monid.monidFor }), {}));
    expect(out.next).toContain('june_remember kind "handles"');
    expect(monid.monidFor).not.toHaveBeenCalled();
  });

  it("only fetches the platforms the creator has", async () => {
    const creator = await makeCreator(db, { igHandle: null });
    const monid = fakeMonid({ x: questionWinsFixture() });
    await juneToday(makeCtx(db, creator, { monidFor: monid.monidFor }), {});
    expect(monid.client.userPosts).toHaveBeenCalledTimes(1);
    expect(monid.client.userPosts).toHaveBeenCalledWith("x", "demo_x", { limit: 20 });
  });

  it("drops malformed posts from the provider", async () => {
    const creator = await makeCreator(db);
    const bad = { ...makePost({}), postedAt: "yesterday" } as Post;
    const wrongPlatform = makePost({ platform: "instagram" });
    const monid = fakeMonid({ x: [bad, wrongPlatform, makePost({ id: "fine" })] });
    const out = success(await juneToday(makeCtx(db, creator, { monidFor: monid.monidFor }), {}));
    expect(out.recent.map((p) => p.id)).toEqual(["fine"]);
  });

  it("tells the model to reconnect when the creator is unknown", async () => {
    const creator = await makeCreator(db);
    const ghost = makeCtx(db, { ...creator, id: "00000000-0000-4000-8000-000000000000" });
    expect(errorText(await juneToday(ghost, {}))).toBe(RECONNECT);
    const other = makeCtx(db, creator, {
      loadCreator: async () => ({ ...creator, id: "00000000-0000-4000-8000-000000000001" }),
    });
    expect(errorText(await juneToday(other, {}))).toBe(RECONNECT);
  });

  it("without a key or a Monid connection, asks the creator to connect Monid (no ideas)", async () => {
    const creator = await makeCreator(db);
    const fake = fakeMonid({ x: [makePost({ id: "never" })] });
    const ctx = makeCtx(db, creator, {
      loadCreator: async () => {
        throw new Error("Add your Monid key first");
      },
      monidConnected: async () => false,
      monidFor: fake.monidFor,
    });
    const out = success(await juneToday(ctx, {}));
    expect(TodayOutput.parse(out)).toBeTruthy();
    expect(out.next).toContain("Connect Monid in your June dashboard: https://june.test/dashboard");
    expect(out.next).toContain("Don't write ideas");
    expect(out.recent).toEqual([]);
    expect(fake.monidFor).not.toHaveBeenCalled();
  });

  it("uses the creator's Monid connection when there is no key", async () => {
    const creator = await makeCreator(db);
    const fake = fakeMonid({ x: [makePost({ id: "via-mcp" })] });
    const ctx = makeCtx(db, creator, {
      loadCreator: async () => ({ ...creator, monidApiKey: "" }),
      monidConnected: async () => true,
      monidFor: fake.monidFor,
    });
    const out = success(await juneToday(ctx, {}));
    expect(fake.monidFor).toHaveBeenCalledWith({
      creatorId: creator.id,
      apiKey: "",
      via: "connection",
    });
    expect(out.recent.map((p) => p.id)).toContain("via-mcp");
    expect(out.profile?.stats?.x?.sample).toBeGreaterThan(0);
  });

  it("keeps the legacy key path: a creator with a key fetches with it, never via the connection", async () => {
    const creator = await makeCreator(db);
    const fake = fakeMonid({ x: [makePost({ id: "via-key" })] });
    const connected = vi.fn(async () => true);
    const ctx = makeCtx(db, creator, { monidFor: fake.monidFor, monidConnected: connected });
    const out = success(await juneToday(ctx, {}));
    expect(fake.monidFor).toHaveBeenCalledWith({ creatorId: creator.id, apiKey: FAKE_KEY });
    expect(connected).not.toHaveBeenCalled();
    expect(out.recent.map((p) => p.id)).toContain("via-key");
  });

  it("saves profile stats and passes onboarding answers through, capped", async () => {
    const creator = await makeCreator(db);
    await db
      .update(creators)
      .set({
        onboarding: {
          niche: "home cafe recipes",
          goals: ["grow on reels", "x".repeat(500)],
          cadence: 4,
          nested: { ignored: true },
          "bad key!": "dropped",
        },
      })
      .where(eq(creators.id, creator.id));
    const posts = questionWinsFixture();
    const ctx = makeCtx(db, creator, { monidFor: fakeMonid({ x: posts }).monidFor });
    const out = success(await juneToday(ctx, {}));
    expect(out.profile?.onboarding).toEqual({
      niche: "home cafe recipes",
      goals: ["grow on reels", `${"x".repeat(59)}…`],
      cadence: 4,
    });
    const [row] = await db
      .select({ stats: creators.profileStats, at: creators.profileUpdatedAt })
      .from(creators)
      .where(eq(creators.id, creator.id));
    expect(ProfileStats.parse(row?.stats).x?.sample).toBeGreaterThan(0);
    expect(row?.at).toBeInstanceOf(Date);
    expect(jsonSize(out)).toBeLessThan(8000);
  });

  it("rejects an oversized focus with a fix", async () => {
    const creator = await makeCreator(db);
    const text = errorText(await juneToday(makeCtx(db, creator), { focus: "x".repeat(201) }));
    expect(text).toContain("200 characters");
  });

  it("keeps the worst-case bundle under 8,000 characters", async () => {
    const creator = await makeCreator(db);
    const long = (n: number, tag: string) =>
      `"${tag}" ✨ ${"word ".repeat(n)}\n— with "quotes" & emoji 🎉🎉`.slice(0, n);
    const maxVoice: VoiceProfile = {
      summary: long(400, "summary"),
      niche: long(80, "niche"),
      tone: Array.from({ length: 5 }, (_, i) => long(40, `tone${i}`)),
      do: Array.from({ length: 8 }, (_, i) => long(120, `do${i}`)),
      dont: Array.from({ length: 8 }, (_, i) => long(120, `dont${i}`)),
      keywords: Array.from({ length: 6 }, (_, i) => long(40, `kw${i}`)),
      hashtags: Array.from({ length: 6 }, (_, i) => long(40, `tag${i}`)),
    };
    await db.insert(voiceProfiles).values({ creatorId: creator.id, profile: maxVoice });
    for (let i = 0; i < 12; i++) {
      await db
        .insert(rules)
        .values({ creatorId: creator.id, text: long(200, `rule${i}`), status: "active" });
    }
    const bigPosts = (platform: "x" | "instagram") =>
      Array.from({ length: 30 }, (_, i) =>
        makePost({
          platform,
          id: `${platform}-big-${"9".repeat(20)}-${i}`,
          text: long(2000, `post${i}`),
          likes: 1_000_000 + i,
          comments: 99_999,
          postedAt: dayAt(1 + (i % 28)),
        }),
      );
    const example = makePost({
      text: long(2000, "trend"),
      url: `https://x.com/${"a".repeat(200)}`,
    });
    const trends = Array.from({ length: 16 }, (_, i) =>
      trend("x", long(80, `topic${i}`), 1000 + i, { ...example, id: `t${i}` }),
    );
    const monid = fakeMonid({
      x: bigPosts("x"),
      instagram: new Error(long(500, "instagram failure")),
      xTrends: trends,
      igTrends: new Error(long(500, "hashtag failure")),
      warnings: { x: long(500, "x warning"), xTrends: long(500, "trend warning") },
    });
    const res = await juneToday(makeCtx(db, creator, { monidFor: monid.monidFor }), {
      focus: long(200, "focus"),
    });
    const out = success(res);
    expect(() => TodayOutput.parse(out)).not.toThrow();
    expect(jsonSize(out)).toBeLessThan(8000);
    expect(out.voice).toEqual(maxVoice);
    expect(out.rules).toHaveLength(8);
    expect(out.next.length).toBeLessThanOrEqual(600);
  });

  it("matches drafts the creator posted and reports how they did", async () => {
    const creator = await makeCreator(db);
    const ctxBase = makeCtx(db, creator);
    const draft = {
      xText:
        "Shipping small things often beats shipping one big thing rarely. What did you ship today?",
      reel: {
        hook: "Small ships, every day",
        caption: "Small ships, every day.\n\nWhat did you ship today?\n\n#buildinpublic",
        broll: [{ shot: "Pushing a tiny commit", seconds: 4, source: "film" as const }],
      },
      trend: "evergreen",
      why: "Invites replies",
      score: 8,
    };
    const shown = success(await juneShow(ctxBase, { drafts: [draft] }));
    const draftId = shown.draftIds[0];
    const later = new Date(Date.now() + 3_600_000).toISOString();
    const posts = [
      ...questionWinsFixture(),
      makePost({ id: "from-june", text: `${draft.xText} 🚀`, likes: 300, postedAt: later }),
    ];
    const monid = fakeMonid({ x: posts });
    const ctx = makeCtx(db, creator, { monidFor: monid.monidFor });

    const out = success(await juneToday(ctx, {}));
    expect(out.postedFromJune).toHaveLength(1);
    expect(out.postedFromJune[0]).toMatchObject({ draftId, platform: "x" });
    expect(out.postedFromJune[0]?.vsMedian).toBeGreaterThan(2);
    expect(out.next).toContain("postedFromJune");
    const [row] = await db
      .select()
      .from(drafts)
      .where(eq(drafts.id, draftId ?? ""));
    expect(row).toMatchObject({
      status: "posted",
      matchedPlatform: "x",
      matchedPostId: "from-june",
    });

    // A second visit reports it again without matching it twice.
    const again = success(await juneToday(ctx, {}));
    expect(again.postedFromJune).toEqual(out.postedFromJune);
  });

  it("never proposes a rejected pattern again", async () => {
    const creator = await makeCreator(db);
    const monid = fakeMonid({ x: questionWinsFixture() });
    const ctx = makeCtx(db, creator, { monidFor: monid.monidFor });
    const first = success(await juneToday(ctx, {}));
    expect(first.observation?.key).toBe("x:ends_with_question");

    success(
      await juneRemember(ctx, {
        kind: "rule",
        decision: "reject",
        text: first.observation?.suggestedRule,
        observationKey: first.observation?.key,
      }),
    );
    const second = success(await juneToday(ctx, {}));
    expect(second.observation).toBeNull();
    expect(second.next).not.toContain("ruleProposal");
  });

  it("only sees its own creator's memory", async () => {
    const a = await makeCreator(db);
    const b = await makeCreator(db);
    await db.insert(voiceProfiles).values({ creatorId: b.id, profile: VOICE });
    await db.insert(rules).values({ creatorId: b.id, text: "B's rule", status: "active" });
    await db.insert(rules).values({
      creatorId: b.id,
      text: "B rejected",
      status: "rejected",
      observationKey: "x:ends_with_question",
    });
    const monid = fakeMonid({ x: questionWinsFixture() });
    const out = success(await juneToday(makeCtx(db, a, { monidFor: monid.monidFor }), {}));
    expect(out.voice).toBeNull();
    expect(out.rules).toEqual([]);
    // B's decision does not hide the pattern from A.
    expect(out.observation?.key).toBe("x:ends_with_question");
  });
});

describe("fitToday", () => {
  it("returns small bundles untouched", () => {
    const small = {
      creator: { x: "a", instagram: null },
      needsVoice: false,
      voice: null,
      rules: [],
      recent: [],
      trends: [],
      observation: null,
      postedFromJune: [],
      warnings: [],
      spentTodayUsd: 0,
      next: "Write 3 drafts.",
      profileConfirmed: false,
    };
    expect(fitToday(small)).toBe(small);
  });
});
