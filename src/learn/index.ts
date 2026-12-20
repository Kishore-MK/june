/**
 * Learn engine (feat/tools owns it). Plain statistics, no model calls. See plans/04-memory-and-data.md.
 */
import type { Metrics, Observation, Post, PostSummary } from "@/core/contracts";

/** Engagement used everywhere: likes + 2*comments + 3*shares. Views are not used (often missing). */
export function engagement(m: Metrics): number {
  return m.likes + 2 * m.comments + 3 * m.shares;
}

export function medianEngagement(_posts: Post[]): number {
  throw new Error("TODO(feat/tools): implement medianEngagement");
}

export function summarize(_posts: Post[], _median: number, _limit: number): PostSummary[] {
  throw new Error("TODO(feat/tools): implement summarize");
}

/** Best new pattern with enough evidence, skipping keys the creator already accepted or rejected. */
export function findObservation(
  _posts: Post[],
  _decidedKeys: ReadonlySet<string>,
): Observation | null {
  throw new Error("TODO(feat/tools): implement findObservation");
}

/** Finds which shown drafts the creator actually posted (fuzzy text match against their posts). */
export function matchDrafts(
  _drafts: { id: string; xText: string; igCaption: string }[],
  _posts: Post[],
): { draftId: string; platform: Post["platform"]; postId: string }[] {
  throw new Error("TODO(feat/tools): implement matchDrafts");
}
