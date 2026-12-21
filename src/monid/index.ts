/**
 * Monid workstream (feat/monid-client) owns this folder. See plans/06-monid.md.
 * Contract used by the auth sign-in page (validateMonidKey) and by the tools (monidFor).
 *
 * - monidFor(ctx) → MonidClient: userPosts, trends, spentTodayUsd. Runs on the creator's own key
 *   and credit, caches public responses for 1 hour in monid_cache, writes one monid_calls row per
 *   run or cache hit, and upserts the creator's posts into `posts`. Errors never throw out of
 *   userPosts/trends: they come back as a plain-language `warning`.
 * - validateMonidKey(apiKey) → { ok } | { ok: false, reason }. Free (GET /v1/auth/whoami), answers
 *   within 4.5 s; `reason` is short and written for the creator.
 *
 * Tests inject db/fetch/clock through createMonidClient (./client) and checkMonidKey (./validate).
 */
import { createMonidClient } from "./client";
import { mcpRunner } from "./mcp-run";
import type { MonidClient, MonidCtx } from "./types";
import { checkMonidKey } from "./validate";

export type { MonidClient, MonidCtx } from "./types";

export function monidFor(ctx: MonidCtx): MonidClient {
  if (ctx.via === "connection") {
    return createMonidClient(ctx, { runner: mcpRunner(ctx.creatorId) });
  }
  return createMonidClient(ctx);
}

/** Checks a pasted key with a free call. Used by the sign-in page before we store anything. */
export function validateMonidKey(
  apiKey: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  return checkMonidKey(apiKey);
}
