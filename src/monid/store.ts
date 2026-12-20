/**
 * Postgres side of the Monid client: response cache, spend ledger and post upserts.
 * Tables: monid_cache, monid_calls, posts (src/db/schema.ts, plans/04-memory-and-data.md).
 */
import { createHash } from "node:crypto";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import type { Post } from "@/core/contracts";
import type { Db } from "@/db/client";
import { monidCache, monidCalls, posts } from "@/db/schema";
import { isRecord } from "./normalize";

export const CACHE_TTL_MS = 60 * 60 * 1000;
/** Bumped when normalization changes, so older cached entries are treated as misses. */
export const CACHE_VERSION = 1;

/** JSON with object keys sorted at every level, so equal inputs always hash the same. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (isRecord(v)) {
    const keys = Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

/** sha256(provider + endpoint + canonical input JSON), hex. */
export function cacheKey(provider: string, endpoint: string, input: unknown): string {
  return createHash("sha256")
    .update(`${provider}\n${endpoint}\n${canonicalJson(input)}`)
    .digest("hex");
}

interface CachedPosts {
  v: number;
  posts: Post[];
}

function isCachedPosts(v: unknown): v is CachedPosts {
  return isRecord(v) && v.v === CACHE_VERSION && Array.isArray(v.posts);
}

/** Fresh (< 1 h) cached posts for each key that has them. */
export async function cacheGetMany(
  db: Db,
  keys: string[],
  nowMs: number,
): Promise<Map<string, Post[]>> {
  const found = new Map<string, Post[]>();
  if (keys.length === 0) return found;
  const rows = await db
    .select({ key: monidCache.key, response: monidCache.response })
    .from(monidCache)
    .where(
      and(inArray(monidCache.key, keys), gte(monidCache.fetchedAt, new Date(nowMs - CACHE_TTL_MS))),
    );
  for (const r of rows) if (isCachedPosts(r.response)) found.set(r.key, r.response.posts);
  return found;
}

/** Stores normalized posts (not the Monid envelope or any request header) under `key`. */
export async function cachePut(
  db: Db,
  entry: { key: string; provider: string; endpoint: string; posts: Post[] },
  nowMs: number,
): Promise<void> {
  const response: CachedPosts = { v: CACHE_VERSION, posts: entry.posts };
  const fetchedAt = new Date(nowMs);
  await db
    .insert(monidCache)
    .values({
      key: entry.key,
      provider: entry.provider,
      endpoint: entry.endpoint,
      response,
      fetchedAt,
    })
    .onConflictDoUpdate({ target: monidCache.key, set: { response, fetchedAt } });
}

const TERMINAL = new Set(["COMPLETED", "FAILED", "BLOCKED", "STOPPED", "TIMED_OUT"]);

export interface CallRow {
  creatorId: string;
  provider: string;
  endpoint: string;
  status: string;
  runId: string | null;
  costUsd: number;
  cached: boolean;
}

/**
 * One monid_calls row per run attempt or cache hit. A finished run that comes back again (an
 * idempotent replay of the same runId) is not recorded twice, so its cost is counted once.
 */
export async function recordCall(db: Db, row: CallRow, nowMs: number): Promise<void> {
  if (row.runId && TERMINAL.has(row.status)) {
    const dup = await db
      .select({ id: monidCalls.id })
      .from(monidCalls)
      .where(
        and(
          eq(monidCalls.creatorId, row.creatorId),
          eq(monidCalls.runId, row.runId),
          eq(monidCalls.status, row.status),
        ),
      )
      .limit(1);
    if (dup.length > 0) return;
  }
  await db.insert(monidCalls).values({
    creatorId: row.creatorId,
    provider: row.provider,
    endpoint: row.endpoint,
    status: row.status.slice(0, 64),
    runId: row.runId,
    costUsd: Math.max(0, row.costUsd).toFixed(6),
    cached: row.cached,
    createdAt: new Date(nowMs),
  });
}

/** Start of the current UTC day. */
export function utcDayStart(nowMs: number): Date {
  const d = new Date(nowMs);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** What this creator's Monid runs cost today (UTC), in USD. */
export async function spentTodayUsd(db: Db, creatorId: string, nowMs: number): Promise<number> {
  const [row] = await db
    .select({ total: sql<string | null>`coalesce(sum(${monidCalls.costUsd}), 0)::text` })
    .from(monidCalls)
    .where(and(eq(monidCalls.creatorId, creatorId), gte(monidCalls.createdAt, utcDayStart(nowMs))));
  const n = Number(row?.total ?? 0);
  return Number.isFinite(n) ? Math.round(n * 1e6) / 1e6 : 0;
}

/** Latest snapshot of each of the creator's posts: INSERT … ON CONFLICT DO UPDATE. */
export async function upsertPosts(
  db: Db,
  creatorId: string,
  list: Post[],
  nowMs: number,
): Promise<void> {
  const seen = new Set<string>();
  const rows = list
    .filter((p) => {
      const k = `${p.platform}:${p.id}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((p) => ({
      creatorId,
      platform: p.platform,
      postId: p.id,
      url: p.url,
      text: p.text,
      kind: p.kind,
      postedAt: new Date(p.postedAt),
      metrics: p.metrics,
      fetchedAt: new Date(nowMs),
    }));
  if (rows.length === 0) return;
  await db
    .insert(posts)
    .values(rows)
    .onConflictDoUpdate({
      target: [posts.creatorId, posts.platform, posts.postId],
      set: {
        url: sql`excluded.url`,
        text: sql`excluded.text`,
        kind: sql`excluded.kind`,
        postedAt: sql`excluded.posted_at`,
        metrics: sql`excluded.metrics`,
        fetchedAt: sql`excluded.fetched_at`,
      },
    });
}
