/**
 * The observation engine (plans/04, "Observation"). For each feature it compares the median
 * engagement of posts with the feature to posts without it, on the same platform, and returns the
 * single strongest pattern with enough evidence. Deterministic: same posts in, same answer out.
 */
import type { Observation, Platform, Post } from "@/core/contracts";
import { FEATURES, type FeatureCtx, fillTemplate, normalizeTopics } from "./features";
import { engagement, learnablePosts, median, round2 } from "./stats";

/** Minimum posts on each side of a split before a feature is considered. */
export const MIN_EACH_SIDE = 3;
/** A "do" pattern needs at least this lift. */
export const LIFT_UP = 1.5;
/** A "don't" pattern needs at most this lift. */
export const LIFT_DOWN = 0.67;

export interface ObserveOptions {
  /** Trend topics (keywords/hashtags); enables the "rides a trend" feature. */
  trendTopics?: readonly string[];
  /** IANA time zone for posting-hour buckets (default "UTC"). */
  timeZone?: string;
}

export interface Candidate extends Observation {
  /** max(lift, 1/lift) × min(nWith, nWithout): how strong and how well-supported the pattern is. */
  score: number;
  direction: "do" | "dont";
}

/** The observation key for a feature on a platform, e.g. "x:ends_with_question". */
export function observationKey(platform: Platform, featureId: string): string {
  return `${platform}:${featureId}`;
}

/**
 * Lift of a split. Medians get +1 smoothing so a zero median never divides by zero and a
 * 1-vs-0 like split does not look like an infinite lift.
 */
export function lift(withF: readonly number[], without: readonly number[]): number {
  return (median(withF) + 1) / (median(without) + 1);
}

/** Every feature split that clears the evidence and lift thresholds, strongest first. */
export function observationCandidates(
  posts: readonly Post[],
  decidedKeys: ReadonlySet<string>,
  opts: ObserveOptions = {},
): Candidate[] {
  const ctx: FeatureCtx = {
    trendTopics: normalizeTopics(opts.trendTopics ?? []),
    timeZone: opts.timeZone ?? "UTC",
  };
  const own = learnablePosts(posts);
  const out: Candidate[] = [];

  for (const platform of ["x", "instagram"] as const) {
    const ps = own.filter((p) => p.platform === platform);
    if (ps.length < MIN_EACH_SIDE * 2) continue;

    for (const f of FEATURES) {
      if (!f.platforms.includes(platform)) continue;
      const key = observationKey(platform, f.id);
      // One decision per feature (either direction): a rejected or removed pattern never returns.
      if (decidedKeys.has(key)) continue;

      const withF: Post[] = [];
      const without: Post[] = [];
      for (const p of ps) (f.test(p, ctx) ? withF : without).push(p);
      if (withF.length < MIN_EACH_SIDE || without.length < MIN_EACH_SIDE) continue;

      const l = lift(
        withF.map((p) => engagement(p.metrics)),
        without.map((p) => engagement(p.metrics)),
      );
      const direction = l >= LIFT_UP ? "do" : l <= LIFT_DOWN ? "dont" : null;
      if (!direction) continue;

      const examples = [...withF].sort((a, b) =>
        direction === "do"
          ? engagement(b.metrics) - engagement(a.metrics)
          : engagement(a.metrics) - engagement(b.metrics),
      );
      out.push({
        key,
        platform,
        label: fillTemplate(f.label, platform, ctx.timeZone),
        lift: Math.max(round2(l), 0.01),
        nWith: withF.length,
        nWithout: without.length,
        exampleIds: examples.slice(0, 3).map((p) => p.id),
        suggestedRule: fillTemplate(
          direction === "do" ? f.doRule : f.dontRule,
          platform,
          ctx.timeZone,
        ).slice(0, 200),
        score: Math.max(l, 1 / l) * Math.min(withF.length, without.length),
        direction,
      });
    }
  }

  return out.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
}

/** Best new pattern with enough evidence, skipping keys the creator already accepted or rejected. */
export function findObservation(
  posts: Post[],
  decidedKeys: ReadonlySet<string>,
  opts: ObserveOptions = {},
): Observation | null {
  const best = observationCandidates(posts, decidedKeys, opts)[0];
  if (!best) return null;
  const { score: _score, direction: _direction, ...observation } = best;
  return observation;
}
