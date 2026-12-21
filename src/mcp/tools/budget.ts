/**
 * Keeps june_today's structuredContent under the 8,000-character target (plans/02: the model reads
 * it word for word). Voice, rules and `next` are never cut; post and trend samples shrink first.
 */
import type { TodayOutput } from "@/core/contracts";
import { trimText } from "@/learn";

/** Target for JSON.stringify(structuredContent).length, with margin under 8,000. */
export const TODAY_BUDGET = 7600;

type Step = (o: TodayOutput) => TodayOutput;

const trimRecent =
  (max: number): Step =>
  (o) => ({ ...o, recent: o.recent.map((p) => ({ ...p, text: trimText(p.text, max) })) });
const trimTrends =
  (max: number): Step =>
  (o) => ({
    ...o,
    trends: o.trends.map((t) => ({ ...t, exampleText: trimText(t.exampleText, max) })),
  });
const keepRecent =
  (n: number): Step =>
  (o) => ({ ...o, recent: o.recent.slice(0, n) });
const keepTrends =
  (n: number): Step =>
  (o) => ({ ...o, trends: o.trends.slice(0, n) });

type Stats = NonNullable<NonNullable<TodayOutput["profile"]>["stats"]>;
const mapStats = (o: TodayOutput, f: (p: NonNullable<Stats["x"]>) => NonNullable<Stats["x"]>) => {
  const stats = o.profile?.stats;
  if (!o.profile || !stats) return o;
  return {
    ...o,
    profile: {
      ...o.profile,
      stats: {
        ...stats,
        x: stats.x && f(stats.x),
        instagram: stats.instagram && f(stats.instagram),
      },
    },
  };
};
const trimTopPosts =
  (max: number): Step =>
  (o) =>
    mapStats(o, (p) => ({
      ...p,
      topPosts: p.topPosts.map((t) => ({ ...t, text: trimText(t.text, max) })),
    }));
const dropTopPosts: Step = (o) => mapStats(o, (p) => ({ ...p, topPosts: [] }));
const trimOnboarding: Step = (o) => {
  const ob = o.profile?.onboarding;
  if (!o.profile || !ob) return o;
  const out: Record<string, string | number | string[]> = {};
  for (const [k, v] of Object.entries(ob)) {
    out[k] = typeof v === "string" ? trimText(v, 80) : Array.isArray(v) ? v.slice(0, 4) : v;
  }
  return { ...o, profile: { ...o.profile, onboarding: out } };
};

const STEPS: Step[] = [
  trimTrends(140),
  trimRecent(160),
  keepRecent(10),
  keepTrends(4),
  trimTopPosts(60),
  trimRecent(100),
  trimTrends(80),
  keepRecent(6),
  keepTrends(2),
  dropTopPosts,
  trimOnboarding,
  (o) => ({ ...o, warnings: o.warnings.map((w) => trimText(w, 80)) }),
  keepRecent(3),
  keepTrends(0),
  (o) => ({ ...o, postedFromJune: o.postedFromJune.slice(0, 2), warnings: o.warnings.slice(0, 2) }),
  keepRecent(0),
];

export function jsonSize(o: unknown): number {
  return JSON.stringify(o).length;
}

export function fitToday(out: TodayOutput, budget = TODAY_BUDGET): TodayOutput {
  let o = out;
  for (const step of STEPS) {
    if (jsonSize(o) <= budget) return o;
    o = step(o);
  }
  return o;
}
