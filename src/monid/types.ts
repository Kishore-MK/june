import type { Platform, Post, Trend } from "@/core/contracts";
import type { Db } from "@/db/client";
import type { FetchLike, RunOptions, RunOutcome, RunRequest } from "./run";

export interface MonidCtx {
  creatorId: string;
  /**
   * Decrypted Monid API key (legacy creators). Never log it, never return it in a tool result.
   * Empty when `via` is "connection".
   */
  apiKey: string;
  /** "connection": run through the creator's Monid connection (June's MCP client). Default "key". */
  via?: "key" | "connection";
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
    /** `excludeAuthor`: the creator's own handle on that platform; their posts are not trends. */
    opts?: { limit?: number; excludeAuthor?: string | null },
  ): Promise<{ trends: Trend[]; warning?: string }>;
  /** What this creator's runs cost today (UTC), from monid_calls. */
  spentTodayUsd(): Promise<number>;
}

/** Optional dependencies, injected by tests. Production uses the defaults. */
export interface MonidDeps {
  /** Defaults to the shared `db()` client. */
  db?: Db;
  /** Defaults to global fetch. */
  fetch?: FetchLike;
  /** Defaults to https://api.monid.ai */
  baseUrl?: string;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Runs one endpoint. Defaults to Monid's REST API with the creator's key (run.ts). */
  runner?: (req: RunRequest, opts: RunOptions) => Promise<RunOutcome>;
  /** Time budget for one userPosts/trends call, fallbacks and polling included. Default 60 000 ms. */
  deadlineMs?: number;
}
