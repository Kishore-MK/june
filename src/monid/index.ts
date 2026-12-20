/**
 * Monid workstream (feat/monid) owns this folder. See plans/06-monid.md.
 * Contract used by the auth sign-in page (validateMonidKey) and by the tools (monidFor).
 */
import type { Platform, Post, Trend } from "@/core/contracts";

export interface MonidCtx {
  creatorId: string;
  /** Decrypted Monid API key. Never log it, never return it in a tool result. */
  apiKey: string;
}

export interface MonidClient {
  /** The creator's own recent posts with metrics, newest first. Results are cached and upserted into `posts`. */
  userPosts(
    platform: Platform,
    handle: string,
    opts?: { limit?: number },
  ): Promise<{ posts: Post[]; warning?: string }>;
  /** Hot posts for the creator's niche keywords (X) or hashtags (Instagram), ranked by heat. */
  trends(
    platform: Platform,
    topics: string[],
    opts?: { limit?: number },
  ): Promise<{ trends: Trend[]; warning?: string }>;
  /** What this creator's runs cost today (UTC), from monid_calls. */
  spentTodayUsd(): Promise<number>;
}

export function monidFor(_ctx: MonidCtx): MonidClient {
  throw new Error("TODO(feat/monid): implement monidFor");
}

/** Checks a pasted key with a free call. Used by the sign-in page before we store anything. */
export async function validateMonidKey(
  _apiKey: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  throw new Error("TODO(feat/monid): implement validateMonidKey");
}
