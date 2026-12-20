/**
 * Posted-from-June matching (plans/04, step 5): which shown drafts did the creator actually post?
 * Similarity is the Jaccard index of character trigrams over normalized text (lowercase, no links,
 * mentions, hashtags, emoji or punctuation), so small edits still match and unrelated posts do not.
 */
import type { Post } from "@/core/contracts";
import { jaccard, normalizeForMatch, trigrams } from "./text";

/** Minimum similarity for a match (plans/04). */
export const MATCH_THRESHOLD = 0.8;
/** Normalized texts shorter than this never match: "gm" is not evidence. */
export const MIN_MATCH_CHARS = 20;
/** A post may be stamped slightly before the draft row (clock skew between Monid and our DB). */
export const MATCH_SKEW_MS = 10 * 60 * 1000;

export interface DraftForMatch {
  id: string;
  xText: string;
  igCaption: string;
  /** When the draft was shown. Posts published before this cannot have come from June. */
  createdAt?: Date | string;
}

export interface DraftMatch {
  draftId: string;
  platform: Post["platform"];
  postId: string;
  similarity: number;
}

/** Similarity in [0, 1] of two raw texts; 0 when either is too short to be evidence. */
export function textSimilarity(a: string, b: string): number {
  const na = normalizeForMatch(a);
  const nb = normalizeForMatch(b);
  if (na.length < MIN_MATCH_CHARS || nb.length < MIN_MATCH_CHARS) return 0;
  return jaccard(trigrams(na), trigrams(nb));
}

/**
 * Finds which shown drafts the creator actually posted. A draft matches a post when its X text
 * (for X posts) or IG caption (for Instagram posts), or failing that its other text, is at least
 * `threshold` similar. Each draft and each post is used at most once, best matches first.
 */
export function matchDrafts(
  drafts: DraftForMatch[],
  posts: Post[],
  opts: { threshold?: number } = {},
): DraftMatch[] {
  const threshold = opts.threshold ?? MATCH_THRESHOLD;
  const candidates: DraftMatch[] = [];

  for (const d of drafts) {
    const shownAt = d.createdAt ? new Date(d.createdAt).getTime() : Number.NEGATIVE_INFINITY;
    for (const p of posts) {
      if (p.kind === "repost") continue;
      if (Date.parse(p.postedAt) < shownAt - MATCH_SKEW_MS) continue;
      const [primary, secondary] =
        p.platform === "x" ? [d.xText, d.igCaption] : [d.igCaption, d.xText];
      const similarity = Math.max(
        textSimilarity(primary, p.text),
        textSimilarity(secondary, p.text),
      );
      if (similarity >= threshold) {
        candidates.push({ draftId: d.id, platform: p.platform, postId: p.id, similarity });
      }
    }
  }

  candidates.sort(
    (a, b) =>
      b.similarity - a.similarity ||
      a.draftId.localeCompare(b.draftId) ||
      a.postId.localeCompare(b.postId),
  );
  const usedDrafts = new Set<string>();
  const usedPosts = new Set<string>();
  const out: DraftMatch[] = [];
  for (const c of candidates) {
    const postKey = `${c.platform}:${c.postId}`;
    if (usedDrafts.has(c.draftId) || usedPosts.has(postKey)) continue;
    usedDrafts.add(c.draftId);
    usedPosts.add(postKey);
    out.push(c);
  }
  return out;
}
