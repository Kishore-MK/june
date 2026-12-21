/**
 * Test harness for the tool handlers: a real Postgres connection (DATABASE_URL, set by scripts/dc
 * and CI), throwaway creators, and fakes for Monid, the card and auth's loadCreator.
 * Fake keys only; nothing here is a real credential.
 */
import { randomBytes } from "node:crypto";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { vi } from "vitest";
import type { Platform, Post, Trend } from "@/core/contracts";
import * as schema from "@/db/schema";
import type { MonidClient } from "@/monid";
import type { CardFns, CreatorRecord, JuneDb, ToolCtx } from "../ctx";

export const hasDb = Boolean(process.env.DATABASE_URL);
export const FAKE_KEY = "mk_test_fake_monid_key_0000";
export const TEST_DASHBOARD_URL = "https://june.test/dashboard";

let client: postgres.Sql | undefined;
let database: JuneDb | undefined;

export function testDb(): JuneDb {
  client ??= postgres(process.env.DATABASE_URL ?? "", {
    prepare: false,
    max: 4,
    onnotice: () => {},
  });
  database ??= drizzle(client, { schema });
  return database;
}

export async function closeDb(): Promise<void> {
  await client?.end({ timeout: 5 });
  client = undefined;
  database = undefined;
}

const created: string[] = [];

export async function makeCreator(
  db: JuneDb,
  handles: { xHandle?: string | null; igHandle?: string | null } = {},
): Promise<CreatorRecord> {
  const [row] = await db
    .insert(schema.creators)
    .values({
      xHandle: handles.xHandle === undefined ? "demo_x" : handles.xHandle,
      igHandle: handles.igHandle === undefined ? "demo_ig" : handles.igHandle,
      monidKeyEnc: "v1:fake:fake:fake",
      monidKeyHint: "0000",
      monidKeyLookup: randomBytes(16).toString("hex"),
    })
    .returning();
  if (!row) throw new Error("creator insert failed");
  created.push(row.id);
  return { id: row.id, xHandle: row.xHandle, igHandle: row.igHandle, monidApiKey: FAKE_KEY };
}

/** Deletes every creator this file made (rows in other tables cascade). */
export async function cleanupCreators(db: JuneDb): Promise<void> {
  if (created.length === 0) return;
  await db.delete(schema.creators).where(inArray(schema.creators.id, created.splice(0)));
}

type Source<T> = T | Error | (() => T | Promise<T>);

export interface FakeMonidOptions {
  x?: Source<Post[]>;
  instagram?: Source<Post[]>;
  xTrends?: Source<Trend[]>;
  igTrends?: Source<Trend[]>;
  warnings?: Partial<Record<"x" | "instagram" | "xTrends" | "igTrends", string>>;
  spent?: number;
}

async function resolve<T>(s: Source<T> | undefined, fallback: T): Promise<T> {
  if (s === undefined) return fallback;
  if (s instanceof Error) throw s;
  if (typeof s === "function") return (s as () => T | Promise<T>)();
  return s;
}

export function fakeMonid(opts: FakeMonidOptions = {}) {
  const client: MonidClient = {
    userPosts: vi.fn(async (platform: Platform) => ({
      posts: await resolve(platform === "x" ? opts.x : opts.instagram, []),
      warning: opts.warnings?.[platform],
    })),
    trends: vi.fn(async (platform: Platform) => ({
      trends: await resolve(platform === "x" ? opts.xTrends : opts.igTrends, []),
      warning: opts.warnings?.[platform === "x" ? "xTrends" : "igTrends"],
    })),
    spentTodayUsd: vi.fn(async () => opts.spent ?? 0),
  };
  return { client, monidFor: vi.fn(() => client) };
}

export function fakeCard(over: Partial<CardFns> = {}) {
  return {
    draftsToOpenUI: vi.fn(
      over.draftsToOpenUI ?? ((meta) => `root = Stack([]) // ${meta.drafts.length}`),
    ),
    validateOpenUI: vi.fn<CardFns["validateOpenUI"]>(
      over.validateOpenUI ??
        ((code) =>
          code.startsWith("root")
            ? { ok: true }
            : { ok: false, errors: ["line 1: expected root = …"] }),
    ),
    uiGuide: vi.fn(over.uiGuide ?? (() => "OpenUI guide: use PostCard(...)")),
  } satisfies CardFns;
}

export function makeCtx(
  db: JuneDb,
  creator: CreatorRecord,
  over: Partial<Omit<ToolCtx, "db" | "creatorId">> = {},
): ToolCtx {
  return {
    db,
    creatorId: creator.id,
    loadCreator: async (id) => (id === creator.id ? creator : null),
    monidFor: fakeMonid().monidFor,
    card: fakeCard(),
    now: () => new Date(),
    dashboardUrl: () => TEST_DASHBOARD_URL,
    ...over,
  };
}

export function trend(platform: Platform, topic: string, heat: number, example: Post): Trend {
  return { platform, topic, heat, example };
}
