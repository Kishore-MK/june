/**
 * Reads and writes the creator's profile row and stored posts. Every query filters by creator_id.
 */
import { and, desc, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { type Platform, type Post, Post as PostSchema, type ProfileStats } from "@/core/contracts";
import type * as schema from "@/db/schema";
import { creators, posts } from "@/db/schema";

type Db = PostgresJsDatabase<typeof schema>;

import { computeProfileStats, parseProfileStats } from "./stats";

/** Posts per platform the stats are computed from (newest first). */
export const STATS_POSTS_PER_PLATFORM = 100;

export interface ProfileRow {
  onboarding: unknown;
  stats: ProfileStats | null;
  updatedAt: Date | null;
}

export async function loadProfileRow(db: Db, creatorId: string): Promise<ProfileRow | null> {
  const [row] = await db
    .select({
      onboarding: creators.onboarding,
      stats: creators.profileStats,
      updatedAt: creators.profileUpdatedAt,
    })
    .from(creators)
    .where(eq(creators.id, creatorId))
    .limit(1);
  if (!row) return null;
  return {
    onboarding: row.onboarding,
    stats: parseProfileStats(row.stats),
    updatedAt: row.updatedAt,
  };
}

export interface StoredPosts {
  posts: Post[];
  /** When June last stored a post for this creator (any platform), or null when it never has. */
  newestFetch: Date | null;
}

/** The creator's stored posts, newest first, at most `perPlatform` per platform. */
export async function loadStoredPosts(
  db: Db,
  creatorId: string,
  perPlatform = STATS_POSTS_PER_PLATFORM,
): Promise<StoredPosts> {
  const platforms: Platform[] = ["x", "instagram"];
  const lists = await Promise.all(
    platforms.map((platform) =>
      db
        .select()
        .from(posts)
        .where(and(eq(posts.creatorId, creatorId), eq(posts.platform, platform)))
        .orderBy(desc(posts.postedAt))
        .limit(perPlatform),
    ),
  );
  let newestFetch: Date | null = null;
  const out: Post[] = [];
  for (const r of lists.flat()) {
    if (!newestFetch || r.fetchedAt > newestFetch) newestFetch = r.fetchedAt;
    const parsed = PostSchema.safeParse({
      platform: r.platform,
      id: r.postId,
      url: r.url,
      author: "",
      text: r.text,
      postedAt: r.postedAt.toISOString(),
      kind: r.kind,
      metrics: r.metrics,
    });
    if (parsed.success) out.push(parsed.data);
  }
  return { posts: out, newestFetch };
}

/**
 * Recomputes the creator's profile stats from their stored posts and saves them. Keeps the last
 * known Instagram account numbers unless new ones are passed. Returns what was saved.
 */
export async function refreshProfileStats(
  db: Db,
  creatorId: string,
  nowMs: number,
  opts: {
    account?: ProfileStats["instagramAccount"];
    previous?: ProfileStats | null;
    /** Posts just fetched, merged over the stored ones (they may not be stored yet). */
    fresh?: readonly Post[];
  } = {},
): Promise<ProfileStats> {
  const { posts: stored } = await loadStoredPosts(db, creatorId);
  const byKey = new Map(stored.map((p) => [`${p.platform}:${p.id}`, p]));
  for (const p of opts.fresh ?? []) byKey.set(`${p.platform}:${p.id}`, p);
  const account = opts.account ?? opts.previous?.instagramAccount ?? null;
  const stats = computeProfileStats([...byKey.values()], nowMs, account);
  await db
    .update(creators)
    .set({ profileStats: stats, profileUpdatedAt: new Date(nowMs) })
    .where(eq(creators.id, creatorId));
  return stats;
}
