/**
 * Learn engine (feat/tools owns it). Plain statistics, no model calls. See plans/04-memory-and-data.md.
 */

export {
  FEATURES,
  type Feature,
  type FeatureCtx,
  HOUR_BUCKETS,
  hourIn,
  normalizeTopics,
  ridesTrend,
} from "./features";
export {
  type DraftForMatch,
  type DraftMatch,
  MATCH_THRESHOLD,
  matchDrafts,
  textSimilarity,
} from "./match";
export {
  type Candidate,
  findObservation,
  LIFT_DOWN,
  LIFT_UP,
  lift,
  MIN_EACH_SIDE,
  type ObserveOptions,
  observationCandidates,
  observationKey,
} from "./observe";
export {
  engagement,
  learnablePosts,
  median,
  medianEngagement,
  platformMedians,
  recentSummaries,
  SUMMARY_TEXT_MAX,
  summarize,
  vsMedian,
} from "./stats";
export { normalizeForMatch, trimText } from "./text";
