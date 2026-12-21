/**
 * First data pull right after the creator connects Monid in the dashboard: their X and Instagram
 * posts through the Monid connection, then profile stats, so the dashboard profile exists at
 * sign-up. Bounded by a time budget and never throws: june_today fetches again later anyway.
 */
import { eq } from "drizzle-orm";
import type { Post } from "@/core/contracts";
import { db as defaultDb } from "@/db/client";
import { creators } from "@/db/schema";
import { type MonidClient, monidFor } from "@/monid";
import { loadProfileRow, refreshProfileStats } from "./store";

export interface SyncDeps {
  db?: ReturnType<typeof defaultDb>;
  monid?: MonidClient;
  now?: () => number;
}

export async function syncCreatorData(creatorId: string, deps: SyncDeps = {}): Promise<number> {
  const db = deps.db ?? defaultDb();
  const now = deps.now ?? Date.now;
  const [row] = await db
    .select({ x: creators.xHandle, instagram: creators.igHandle })
    .from(creators)
    .where(eq(creators.id, creatorId))
    .limit(1);
  if (!row || (!row.x && !row.instagram)) return 0;
  const monid = deps.monid ?? monidFor({ creatorId, apiKey: "", via: "connection" });
  const results = await Promise.allSettled([
    row.x ? monid.userPosts("x", row.x, { limit: 20 }) : null,
    row.instagram ? monid.userPosts("instagram", row.instagram, { limit: 24 }) : null,
  ]);
  const fresh: Post[] = results.flatMap((r) =>
    r.status === "fulfilled" && r.value ? r.value.posts : [],
  );
  if (fresh.length > 0) {
    const previous = (await loadProfileRow(db, creatorId))?.stats ?? null;
    await refreshProfileStats(db, creatorId, now(), { fresh, previous });
  }
  return fresh.length;
}

/** syncCreatorData with a time budget; logs (without data) and swallows every failure. */
export async function syncAfterConnect(creatorId: string, budgetMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      syncCreatorData(creatorId),
      new Promise((resolve) => {
        timer = setTimeout(resolve, budgetMs);
      }),
    ]);
  } catch (e) {
    console.error(`[profile] first sync failed: ${e instanceof Error ? e.name : "error"}`);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
