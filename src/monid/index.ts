/**
 * Monid workstream (feat/monid-client) owns this folder. See plans/06-monid.md.
 * Contract used by the auth sign-in page (validateMonidKey) and by the tools (monidFor).
 *
 * - monidFor(ctx, deps?) → MonidClient: userPosts, trends, spentTodayUsd. Runs on the creator's own
 *   key and credit, caches public responses for 1 hour in monid_cache, writes one monid_calls row
 *   per run or cache hit, and upserts the creator's posts into `posts`.
 * - validateMonidKey(key, deps?) → { ok } | { ok: false, reason }. Free (GET /v1/auth/whoami), < 5 s.
 *
 * Errors never throw out of userPosts/trends: they come back as a plain-language `warning`.
 */
export { DEFAULT_DEADLINE_MS, monidFor } from "./client";
export type { MonidClient, MonidCtx, MonidDeps } from "./types";
export { KEY_REASONS, type ValidateDeps, validateMonidKey } from "./validate";
