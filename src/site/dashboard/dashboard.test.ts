import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { baseUrl } from "@/auth/config";
import { upsertCreator } from "@/auth/creators";
import { sha256Hex } from "@/auth/crypto";
import { db, schema } from "@/db/client";
import { POST as disconnectPOST } from "../../../app/dashboard/disconnect/route";
import { loadDashboard } from "./data";
import { createSession, isSameOrigin, SESSION_COOKIE } from "./session";

const hasDb = Boolean(process.env.DATABASE_URL);

describe("dashboard forms", () => {
  it("accepts only same-origin form posts", () => {
    const post = (headers: Record<string, string>) =>
      new Request(`${baseUrl()}/dashboard/sign-in`, { method: "POST", headers });
    expect(isSameOrigin(post({ origin: new URL(baseUrl()).origin }))).toBe(true);
    expect(isSameOrigin(post({ origin: "https://evil.example" }))).toBe(false);
    expect(isSameOrigin(post({ origin: "null", "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(isSameOrigin(post({ "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(isSameOrigin(post({}))).toBe(false);
  });
});

describe.skipIf(!hasDb)("dashboard routes and data", () => {
  const key = `fake_dash_${randomUUID()}`;
  const created: string[] = [];
  const clientId = `dcr_test_${randomUUID()}`;

  afterAll(async () => {
    if (created.length > 0) {
      await db().delete(schema.creators).where(inArray(schema.creators.id, created));
    }
    await db().delete(schema.oauthClients).where(eq(schema.oauthClients.clientId, clientId));
    await db().$client.end({ timeout: 5 });
  });

  it("loads a creator made the old way (key only)", async () => {
    const { id } = await upsertCreator({ monidApiKey: key, xHandle: "dash_demo" });
    created.push(id);
    expect((await loadDashboard(id))?.creator.keyHint).toBe(key.slice(-4));
  });

  it("shows ideas, what was posted, how it did, and the Claude connection", async () => {
    const id = created[0] as string;
    const d = db();
    const t = schema;
    const metrics = (likes: number) => ({ likes, comments: 2, shares: 0, views: null });
    await d.insert(t.posts).values([
      ...[10, 12, 8].map((likes, i) => ({
        creatorId: id,
        platform: "x" as const,
        postId: `old_${i}`,
        text: `older post number ${i}`,
        kind: "post",
        postedAt: new Date(Date.now() - (i + 5) * 86_400_000),
        metrics: metrics(likes),
      })),
      {
        creatorId: id,
        platform: "x" as const,
        postId: "from_june",
        url: "https://x.com/dash_demo/status/1",
        text: "posted from june",
        kind: "post",
        postedAt: new Date(),
        metrics: metrics(40),
      },
    ]);
    const draft = (status: "shown" | "killed" | "posted", n: number) => ({
      creatorId: id,
      xText: `Idea ${n} for X`,
      igCaption: `Idea ${n} for Instagram`,
      trend: "latte art",
      why: "rides a trend",
      score: 80,
      status,
      idemKey: sha256Hex(`${id}-${n}`),
      ...(status === "posted" ? { matchedPlatform: "x" as const, matchedPostId: "from_june" } : {}),
    });
    await d.insert(t.drafts).values([draft("posted", 1), draft("killed", 2), draft("shown", 3)]);
    await d
      .insert(t.rules)
      .values({ creatorId: id, text: "End with a question", status: "active" });
    await d.insert(t.monidCalls).values([
      {
        creatorId: id,
        provider: "anyapi",
        endpoint: "/x",
        status: "COMPLETED",
        costUsd: "0.00025",
      },
      {
        creatorId: id,
        provider: "anyapi",
        endpoint: "/x",
        status: "COMPLETED",
        costUsd: "0",
        cached: true,
      },
    ]);
    await d.insert(t.oauthClients).values({
      clientId,
      kind: "dcr",
      clientName: "Claude",
      redirectUris: ["https://claude.ai/api/mcp/auth_callback"],
      metadata: {},
    });
    await d.insert(t.oauthTokens).values({
      tokenHash: sha256Hex(`refresh-${randomUUID()}`),
      kind: "refresh",
      clientId,
      creatorId: id,
      expiresAt: new Date(Date.now() + 86_400_000),
    });

    const data = await loadDashboard(id);
    expect(data).not.toBeNull();
    if (!data) return;
    expect(data.creator).toMatchObject({ xHandle: "dash_demo", keyHint: key.slice(-4) });
    expect(JSON.stringify(data)).not.toContain(key);
    expect(data.totals).toEqual({
      ideas: 3,
      posted: 1,
      skipped: 1,
      waiting: 1,
      opened_x: 0,
      copied_ig: 0,
    });
    const posted = data.ideas.find((i) => i.status === "posted");
    // Usual X post: median of 14, 16, 12 and 44 engagement = 15; the June post has 44.
    expect(posted?.result).toMatchObject({
      platform: "x",
      url: "https://x.com/dash_demo/status/1",
      vsUsual: 2.9,
    });
    expect(data.rules.active).toEqual(["End with a question"]);
    expect(data.monid).toMatchObject({ runs: 1, spentUsd: 0.00025 });
    expect(data.claude).toMatchObject({ connected: true, clientName: "Claude" });
    expect(data.postsTracked).toBe(4);
    // The chart: 30 UTC days ending today; all three ideas are from today, one of them posted.
    expect(data.daily).toHaveLength(30);
    expect(data.daily.at(-1)).toMatchObject({ ideas: 3, posted: 1 });
    expect(data.daily.slice(0, -1).every((d) => d.ideas === 0)).toBe(true);
  });

  it("signs Claude out of June but keeps the history", async () => {
    const id = created[0] as string;
    const res = await disconnectPOST(
      new Request(`${baseUrl()}/dashboard/disconnect`, {
        method: "POST",
        headers: {
          origin: new URL(baseUrl()).origin,
          cookie: `${SESSION_COOKIE}=${await createSession(id)}`,
        },
      }),
    );
    expect(res.headers.get("location")).toBe(`${baseUrl()}/dashboard?done=disconnected`);
    const data = await loadDashboard(id);
    expect(data?.claude.connected).toBe(false);
    expect(data?.totals.ideas).toBe(3);
  });

  it("ignores a disconnect without a session", async () => {
    const res = await disconnectPOST(
      new Request(`${baseUrl()}/dashboard/disconnect`, {
        method: "POST",
        headers: { origin: new URL(baseUrl()).origin },
      }),
    );
    expect(res.headers.get("location")).toBe(`${baseUrl()}/signin`);
  });
});

describe("server instructions", () => {
  it("tell Claude where this deployment's dashboard is", async () => {
    const { SERVER_INSTRUCTIONS, serverInstructions } = await import("@/mcp/server");
    const text = serverInstructions("https://june.example/dashboard");
    expect(text.startsWith(SERVER_INSTRUCTIONS)).toBe(true);
    expect(text).toContain("https://june.example/dashboard");
    expect(text).toContain("June username and password");
  });
});

describe("ask June links", () => {
  it("open the creator's own Claude with a June request typed in", async () => {
    const { ASK_JUNE, FIRST_PROMPT, claudeAppLink, claudeChatLink } = await import("./prompts");
    for (const a of [...ASK_JUNE.map((x) => x.prompt), FIRST_PROMPT]) {
      // A link can't switch a connector on, so each request names June.
      expect(a).toMatch(/\bJune\b/);
      const url = new URL(claudeChatLink(a));
      expect(url.origin + url.pathname).toBe("https://claude.ai/new");
      expect(url.searchParams.get("q")).toBe(a);
      expect(claudeChatLink(a).length).toBeLessThan(500);
    }
    expect(claudeAppLink("a & b #c")).toBe("claude://claude.ai/new?q=a%20%26%20b%20%23c");
  });
});
