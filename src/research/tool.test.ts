/**
 * The june_research tool handler: input errors, the not-connected path, the text result, and the
 * research memory (creators.last_research) june_show checks references against.
 */
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { creators } from "@/db/schema";
import {
  cleanupCreators,
  closeDb,
  hasDb,
  makeCreator,
  makeCtx,
  testDb,
} from "@/mcp/__fixtures__/harness";
import type { ToolCtx } from "@/mcp/ctx";
import { juneResearch, RESEARCH_DESCRIPTION } from "@/mcp/tools/research";
import type { MonidRequest, MonidResult } from "@/monid/for-creator";
import ytSearchFixture from "./fixtures/sft_free_youtube_search.json";
import { clearResearchCache } from "./run";
import { youtubeSearch } from "./sources";

const ctx = {
  creatorId: "00000000-0000-4000-8000-000000000001",
  now: () => new Date("2026-12-21T06:00:00.000Z"),
  dashboardUrl: () => "https://june.example/dashboard",
} as unknown as ToolCtx;

beforeEach(() => clearResearchCache());

describe("juneResearch", () => {
  it("explains how to fix a bad call", async () => {
    const res = await juneResearch(ctx, { kind: "launch" }, vi.fn());
    expect(res.isError).toBe(true);
    expect(res.content[0]?.text).toMatch(/`kind`.*`topic`/);
  });

  it("returns needsConnect with the dashboard link when Monid isn't connected", async () => {
    const run = vi.fn(
      async (): Promise<MonidResult> => ({ ok: false, reason: "not_connected", message: "x" }),
    );
    const res = await juneResearch(ctx, { kind: "launch", topic: "notes app" }, run);
    expect(res.isError).toBeFalsy();
    if (res.isError) return;
    expect(res.structuredContent).toMatchObject({
      needsConnect: "monid",
      url: "https://june.example/dashboard",
    });
    expect(JSON.parse(res.content[0]?.text ?? "{}").needsConnect).toBe("monid");
  });

  it("tells Claude to call it before writing a video", () => {
    expect(RESEARCH_DESCRIPTION).toMatch(/^Call before writing any video idea/);
  });
});

describe.skipIf(!hasDb)("juneResearch: research memory", () => {
  const db = testDb();
  afterAll(async () => {
    await cleanupCreators(db);
    await closeDb();
  });
  const NOW = new Date("2026-12-22T09:30:00.000Z");

  /** YouTube search answers with the fixture; every other source fails. */
  const run = (videos: unknown) =>
    vi.fn(
      async (_id: string, req: MonidRequest): Promise<MonidResult> =>
        req.endpoint === youtubeSearch.endpoint
          ? { ok: true, output: videos, costUsd: 0 }
          : { ok: false, reason: "failed", message: "not in this test" },
    );

  async function lastResearch(creatorId: string) {
    const [row] = await db
      .select({ last: creators.lastResearch })
      .from(creators)
      .where(eq(creators.id, creatorId));
    return row?.last ?? null;
  }

  it("a research call writes last_research with the reference urls", async () => {
    const creator = await makeCreator(db);
    const ctx = makeCtx(db, creator, { now: () => NOW });
    const res = await juneResearch(
      ctx,
      { kind: "niche", topic: "notes app" },
      run(ytSearchFixture),
    );
    if (res.isError) throw new Error(res.content[0]?.text);
    const urls = (res.structuredContent.references ?? []).map((r) => r.url);
    expect(urls.length).toBeGreaterThan(0);
    expect(await lastResearch(creator.id)).toEqual({ at: NOW.toISOString(), urls });

    // A cached answer an hour later is still research for this visit: the time moves on.
    const later = new Date(NOW.getTime() + 3_600_000);
    const again = await juneResearch(
      makeCtx(db, creator, { now: () => later }),
      { kind: "niche", topic: "notes app" },
      run(ytSearchFixture),
    );
    if (again.isError) throw new Error(again.content[0]?.text);
    expect(again.structuredContent.cached).toBe(true);
    expect(await lastResearch(creator.id)).toEqual({ at: later.toISOString(), urls });
  });

  it("writes empty urls when research found nothing, and nothing when Monid isn't connected", async () => {
    const creator = await makeCreator(db);
    const ctx = makeCtx(db, creator, { now: () => NOW });
    const empty = await juneResearch(
      ctx,
      { kind: "niche", topic: "nothing here" },
      run({ videos: [] }),
    );
    expect(empty.isError).toBeFalsy();
    expect(await lastResearch(creator.id)).toEqual({ at: NOW.toISOString(), urls: [] });

    const other = await makeCreator(db);
    const notConnected = vi.fn(
      async (): Promise<MonidResult> => ({ ok: false, reason: "not_connected", message: "x" }),
    );
    await juneResearch(
      makeCtx(db, other, { now: () => NOW }),
      { kind: "launch", topic: "notes app" },
      notConnected,
    );
    expect(await lastResearch(other.id)).toBeNull();
  });
});
