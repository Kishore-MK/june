/**
 * Reads creators.profile_stats for the dashboard's "Your profile" card. The stats are written by
 * June's server from the creator's own posts (another workstream owns the exact shape), so this
 * reads them loosely: unknown JSON in, a small typed view out, never a throw. Post text in it is
 * untrusted data and is only ever rendered as text.
 */

export interface TopPost {
  text: string;
  url: string | null;
  likes: number | null;
}

export interface PlatformProfile {
  platform: "x" | "instagram";
  postsPerWeek: number | null;
  /** Weekday names, best first (UTC). */
  bestDays: string[];
  /** Hours 0–23, best first (UTC). */
  bestHours: number[];
  medianLength: number | null;
  /** Share of posts that are Reels, 0–100 (Instagram only). */
  reelsShare: number | null;
  topPosts: TopPost[];
}

export interface ProfileView {
  platforms: PlatformProfile[];
}

type Obj = Record<string, unknown>;

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function obj(v: unknown): Obj | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : null;
}

function pick(o: Obj, keys: string[]): unknown {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k];
  return undefined;
}

function num(v: unknown, max = 1e9): number | null {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= max ? n : null;
}

/** A list from an array, or from an object of { key: score } (best score first). */
function list(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  const o = obj(v);
  if (!o) return [];
  return Object.entries(o)
    .filter(([, score]) => typeof score === "number")
    .sort((a, b) => (b[1] as number) - (a[1] as number))
    .map(([k]) => k);
}

function dayName(v: unknown): string | null {
  const item = obj(v);
  const raw = item ? pick(item, ["day", "weekday", "name", "dow"]) : v;
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw >= 0 && raw <= 6 ? (DAYS[raw] ?? null) : null;
  }
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  if (/^[0-6]$/.test(t)) return DAYS[Number(t)] ?? null;
  if (t.length < 3) return null;
  return DAYS.find((d) => d.toLowerCase().startsWith(t.toLowerCase().slice(0, 3))) ?? null;
}

function hour(v: unknown): number | null {
  const item = obj(v);
  const raw = item ? pick(item, ["hour", "hourUtc", "h"]) : v;
  const n = num(raw, 23);
  return n !== null && Number.isInteger(n) ? n : null;
}

/** The URL when it is http(s), else null (no javascript:, data: or relative links). */
export function safeHttpUrl(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 2048) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function topPost(v: unknown): TopPost | null {
  const o = obj(v);
  if (!o) return null;
  const text = pick(o, ["text", "caption", "hook", "title"]);
  if (typeof text !== "string" || !text.trim()) return null;
  const metrics = obj(o.metrics);
  return {
    text: text.replace(/\s+/g, " ").trim().slice(0, 140),
    url: safeHttpUrl(pick(o, ["url", "link", "permalink"])),
    likes: num(pick(o, ["likes", "likeCount"]) ?? metrics?.likes),
  };
}

function uniq<T>(xs: (T | null)[], limit: number): T[] {
  const out: T[] = [];
  for (const x of xs) if (x !== null && !out.includes(x) && out.length < limit) out.push(x);
  return out;
}

function platformProfile(platform: "x" | "instagram", raw: unknown): PlatformProfile | null {
  const o = obj(raw);
  if (!o) return null;
  const share = num(pick(o, ["reelsShare", "reels_share", "reelShare", "reelsPct"]));
  const p: PlatformProfile = {
    platform,
    postsPerWeek: num(pick(o, ["postsPerWeek", "posts_per_week", "perWeek"]), 500),
    bestDays: uniq(
      list(pick(o, ["bestDays", "bestWeekdays", "best_weekdays", "bestDaysUtc"])).map(dayName),
      2,
    ),
    bestHours: uniq(list(pick(o, ["bestHours", "bestHoursUtc", "best_hours_utc"])).map(hour), 2),
    medianLength: num(pick(o, ["medianLength", "median_length", "medianChars"]), 100_000),
    reelsShare:
      platform === "instagram" && share !== null
        ? Math.round(share <= 1 ? share * 100 : Math.min(share, 100))
        : null,
    topPosts: list(pick(o, ["topPosts", "top_posts"]))
      .map(topPost)
      .filter((t): t is TopPost => t !== null)
      .slice(0, 2),
  };
  const empty =
    p.postsPerWeek === null &&
    p.bestDays.length === 0 &&
    p.bestHours.length === 0 &&
    p.medianLength === null &&
    p.topPosts.length === 0;
  return empty ? null : p;
}

/** The card's view of profile_stats, or null when there is nothing usable yet. */
export function readProfile(raw: unknown): ProfileView | null {
  const root = obj(raw);
  if (!root) return null;
  const by = obj(root.platforms) ?? root;
  const platforms = [
    platformProfile("x", by.x),
    platformProfile("instagram", by.instagram ?? by.ig),
  ].filter((p): p is PlatformProfile => p !== null);
  return platforms.length > 0 ? { platforms } : null;
}

/** "14:00" (UTC is said once, in the label). */
export function hourLabel(h: number): string {
  return `${String(h).padStart(2, "0")}:00`;
}
