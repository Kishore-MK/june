/** Pure helpers for the dashboard view: query parsing, links, numbers and dates. */
import type { ConnectProvider } from "@/connect";
import type { DayCount, IdeaStatus } from "./data";

export type StatusFilter = "all" | "waiting" | "opened" | "posted" | "skipped";
export type Range = 14 | 30;

export interface View {
  status: StatusFilter;
  range: Range;
  done?: "disconnected";
  /** `?connected=monid` after a sign-in finished. */
  connected?: ConnectProvider;
  /** `?connect_error=higgsfield` after a sign-in failed. */
  connectError?: ConnectProvider;
}

export type Query = Record<string, string | string[] | undefined>;

const FILTERS: readonly StatusFilter[] = ["all", "waiting", "opened", "posted", "skipped"];

const PROVIDERS: readonly ConnectProvider[] = ["monid", "higgsfield"];
const provider = (v: string | undefined) =>
  PROVIDERS.includes(v as ConnectProvider) ? (v as ConnectProvider) : undefined;

/**
 * Reads `?status=`, `?range=`, `?done=`, `?connected=` and `?connect_error=`; anything unknown
 * falls back to the default.
 */
export function parseView(query: Query = {}): View {
  const one = (k: string) => (typeof query[k] === "string" ? (query[k] as string) : undefined);
  const status = one("status");
  return {
    status: FILTERS.includes(status as StatusFilter) ? (status as StatusFilter) : "all",
    range: one("range") === "30" ? 30 : 14,
    done: one("done") === "disconnected" ? "disconnected" : undefined,
    connected: provider(one("connected")),
    connectError: provider(one("connect_error")),
  };
}

/** A /dashboard link that keeps the other view settings and drops defaults. */
export function dashboardHref(
  view: View,
  change: Partial<Omit<View, "done" | "connected" | "connectError">>,
): string {
  const next = { ...view, ...change };
  const q = new URLSearchParams();
  if (next.range !== 14) q.set("range", String(next.range));
  if (next.status !== "all") q.set("status", next.status);
  const s = q.toString();
  return s ? `/dashboard?${s}` : "/dashboard";
}

/** Which filter an idea's status falls under. */
export function filterOf(status: IdeaStatus): Exclude<StatusFilter, "all"> {
  if (status === "opened_x" || status === "copied_ig") return "opened";
  return status;
}

/** Whole-number share of `total`, 0 when there is nothing to share. */
export function percent(n: number, total: number): number {
  return total > 0 ? Math.round((n / total) * 100) : 0;
}

/** The last `days` entries of a daily series and their totals. */
export function lastDays(daily: readonly DayCount[], days: number) {
  const series = daily.slice(-days);
  let ideas = 0;
  let posted = 0;
  let max = 0;
  for (const d of series) {
    ideas += d.ideas;
    posted += d.posted;
    if (d.ideas > max) max = d.ideas;
  }
  return { series, ideas, posted, max };
}

export function fmt(n: number): string {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

/** Monid spend: four decimals under a dollar, two above. */
export function usd(n: number): string {
  return `$${n.toFixed(n < 1 ? 4 : 2)}`;
}

/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", or a short date. */
export function ago(date: Date, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - date.getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const days = Math.floor(s / 86400);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return date.toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** "Mon 21 Dec" for a YYYY-MM-DD day. */
export function dayLabel(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}
