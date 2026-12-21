/**
 * Everything the dashboard shows, for one signed-in creator. Read-only except `disconnectClaude`.
 * Every query filters by creator_id. No Monid key, token or hash ever leaves this module.
 */
import { and, desc, eq, gt, gte, isNull, sql } from "drizzle-orm";
import { type Connection, type ConnectProvider, listConnections } from "@/connect";
import type { Metrics, VoiceProfile } from "@/core/contracts";
import { db, schema } from "@/db/client";
import { engagement, median } from "@/learn";
import { isStartingFresh, type OnboardingAnswers, readOnboarding } from "@/site/onboarding/schema";
import { type ProfileView, readProfile, safeHttpUrl } from "./profile";

export type IdeaStatus = "waiting" | "opened_x" | "copied_ig" | "posted" | "skipped";

export interface IdeaRow {
  id: string;
  createdAt: Date;
  xText: string;
  igCaption: string;
  trend: string;
  status: IdeaStatus;
  /** Where the Instagram Reel is: none (text idea), planned (has a Reel plan), making, ready, failed. */
  reel: "none" | "planned" | "making" | "ready" | "failed";
  /** The finished Reel (http/https only), or null. */
  videoUrl: string | null;
  /** Set once June found the real post (matched on its next look at your posts). */
  result: {
    platform: "x" | "instagram";
    url: string | null;
    metrics: Metrics;
    /** Engagement divided by your usual (median) post on that platform, 1 decimal. */
    vsUsual: number | null;
  } | null;
}

/** One UTC day of the chart: ideas June gave that day, and how many of them were posted. */
export interface DayCount {
  /** YYYY-MM-DD (UTC). */
  date: string;
  ideas: number;
  posted: number;
}

export interface DashboardData {
  creator: {
    xHandle: string | null;
    igHandle: string | null;
    keyHint: string;
    since: Date;
    onboarding: OnboardingAnswers | null;
    startingFresh: boolean;
  };
  /** From creators.profile_stats, read loosely; null until June has built it. */
  profile: ProfileView | null;
  profileUpdatedAt: Date | null;
  /** Monid and Higgsfield sign-ins made from the dashboard. Missing = not connected. */
  connections: Partial<Record<ConnectProvider, Connection>>;
  claude: { connected: boolean; clientName: string | null; lastSeen: Date | null };
  totals: Record<IdeaStatus | "ideas", number>;
  ideas: IdeaRow[];
  voice: VoiceProfile | null;
  rules: { active: string[]; proposed: string[] };
  monid: { runs: number; spentUsd: number; lastRun: Date | null };
  postsTracked: number;
  /** The last DAILY_DAYS days, oldest first, today last. Days with no ideas are zeros. */
  daily: DayCount[];
}

export const IDEAS_SHOWN = 40;
export const DAILY_DAYS = 30;

const DAY_MS = 86_400_000;

/** YYYY-MM-DD of a date in UTC. */
export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Fills a zeroed series of `days` UTC days ending today from `(day, status, n)` rows. */
export function dailySeries(
  rows: readonly { day: string; status: string; n: number }[],
  now: Date,
  days = DAILY_DAYS,
): DayCount[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const series: DayCount[] = [];
  const index = new Map<string, DayCount>();
  for (let i = days - 1; i >= 0; i--) {
    const d: DayCount = { date: utcDay(new Date(today - i * DAY_MS)), ideas: 0, posted: 0 };
    series.push(d);
    index.set(d.date, d);
  }
  for (const r of rows) {
    const d = index.get(r.day);
    if (!d) continue;
    d.ideas += r.n;
    if (r.status === "posted") d.posted += r.n;
  }
  return series;
}

const STATUS: Record<string, IdeaStatus> = {
  shown: "waiting",
  opened_x: "opened_x",
  copied_ig: "copied_ig",
  posted: "posted",
  killed: "skipped",
};

export async function loadDashboard(
  creatorId: string,
  now = new Date(),
): Promise<DashboardData | null> {
  const { creators, drafts, posts, oauthTokens, oauthClients, voiceProfiles, rules, monidCalls } =
    schema;
  const d = db();

  const [creator] = await d
    .select({
      xHandle: creators.xHandle,
      igHandle: creators.igHandle,
      keyHint: creators.monidKeyHint,
      since: creators.createdAt,
      onboarding: creators.onboarding,
      profileStats: creators.profileStats,
      profileUpdatedAt: creators.profileUpdatedAt,
    })
    .from(creators)
    .where(eq(creators.id, creatorId))
    .limit(1);
  if (!creator) return null;

  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const since = new Date(today - (DAILY_DAYS - 1) * DAY_MS);
  const dayExpr = sql<string>`to_char(${drafts.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;

  const [draftRows, counts, ownPosts, tokenRows, voiceRow, ruleRows, monidRow, dayRows, conns] =
    await Promise.all([
      d
        .select({
          id: drafts.id,
          createdAt: drafts.createdAt,
          xText: drafts.xText,
          igCaption: drafts.igCaption,
          trend: drafts.trend,
          status: drafts.status,
          reel: drafts.reel,
          videoUrl: drafts.videoUrl,
          reelStatus: drafts.reelStatus,
          platform: drafts.matchedPlatform,
          postUrl: posts.url,
          metrics: posts.metrics,
        })
        .from(drafts)
        .leftJoin(
          posts,
          and(
            eq(posts.creatorId, drafts.creatorId),
            eq(posts.platform, drafts.matchedPlatform),
            eq(posts.postId, drafts.matchedPostId),
          ),
        )
        .where(eq(drafts.creatorId, creatorId))
        .orderBy(desc(drafts.createdAt))
        .limit(IDEAS_SHOWN),
      d
        .select({ status: drafts.status, n: sql<number>`count(*)::int` })
        .from(drafts)
        .where(eq(drafts.creatorId, creatorId))
        .groupBy(drafts.status),
      d
        .select({ platform: posts.platform, kind: posts.kind, metrics: posts.metrics })
        .from(posts)
        .where(eq(posts.creatorId, creatorId)),
      d
        .select({
          kind: oauthTokens.kind,
          createdAt: oauthTokens.createdAt,
          expiresAt: oauthTokens.expiresAt,
          clientName: oauthClients.clientName,
        })
        .from(oauthTokens)
        .leftJoin(oauthClients, eq(oauthClients.clientId, oauthTokens.clientId))
        .where(
          and(
            eq(oauthTokens.creatorId, creatorId),
            isNull(oauthTokens.revokedAt),
            gt(oauthTokens.expiresAt, now),
          ),
        )
        .orderBy(desc(oauthTokens.createdAt)),
      d
        .select({ profile: voiceProfiles.profile })
        .from(voiceProfiles)
        .where(eq(voiceProfiles.creatorId, creatorId))
        .limit(1),
      d
        .select({ text: rules.text, status: rules.status })
        .from(rules)
        .where(eq(rules.creatorId, creatorId))
        .orderBy(desc(rules.createdAt)),
      d
        .select({
          runs: sql<number>`count(*)::int`,
          spent: sql<string>`coalesce(sum(${monidCalls.costUsd}), 0)::text`,
          lastRun: sql<Date | null>`max(${monidCalls.createdAt})`,
        })
        .from(monidCalls)
        .where(and(eq(monidCalls.creatorId, creatorId), eq(monidCalls.cached, false))),
      d
        .select({ day: dayExpr, status: drafts.status, n: sql<number>`count(*)::int` })
        .from(drafts)
        .where(and(eq(drafts.creatorId, creatorId), gte(drafts.createdAt, since)))
        .groupBy(dayExpr, drafts.status),
      safeConnections(creatorId),
    ]);

  // Your usual post: the median engagement of your original posts on each platform.
  const usual = { x: 0, instagram: 0 };
  for (const platform of ["x", "instagram"] as const) {
    const mine = ownPosts.filter((p) => p.platform === platform);
    const original = mine.filter((p) => p.kind !== "repost" && p.kind !== "reply");
    usual[platform] = median(
      (original.length > 0 ? original : mine).map((p) => engagement(p.metrics)),
    );
  }

  const ideas: IdeaRow[] = draftRows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt,
    xText: r.xText,
    igCaption: r.igCaption,
    trend: r.trend,
    status: STATUS[r.status] ?? "waiting",
    ...reelOf(r),
    result:
      r.platform && r.metrics
        ? {
            platform: r.platform,
            url: r.postUrl,
            metrics: r.metrics,
            vsUsual:
              usual[r.platform] > 0
                ? Math.round((engagement(r.metrics) / usual[r.platform]) * 10) / 10
                : null,
          }
        : null,
  }));

  const totals: DashboardData["totals"] = {
    ideas: 0,
    waiting: 0,
    opened_x: 0,
    copied_ig: 0,
    posted: 0,
    skipped: 0,
  };
  for (const c of counts) {
    const key = STATUS[c.status] ?? "waiting";
    totals[key] += c.n;
    totals.ideas += c.n;
  }

  const refresh = tokenRows.find((t) => t.kind === "refresh");
  const lastAccess = tokenRows.find((t) => t.kind === "access");
  const monid = monidRow[0];

  const { onboarding, profileStats, profileUpdatedAt, ...who } = creator;
  return {
    creator: {
      ...who,
      keyHint: who.keyHint ?? "",
      onboarding: readOnboarding(onboarding),
      startingFresh: isStartingFresh(onboarding),
    },
    profile: readProfile(profileStats),
    profileUpdatedAt,
    connections: Object.fromEntries(conns.map((c) => [c.provider, c])),
    claude: {
      connected: Boolean(refresh),
      clientName: refresh?.clientName ?? lastAccess?.clientName ?? null,
      lastSeen: lastAccess?.createdAt ?? refresh?.createdAt ?? null,
    },
    totals,
    ideas,
    voice: voiceRow[0]?.profile ?? null,
    rules: {
      active: ruleRows.filter((r) => r.status === "active").map((r) => r.text),
      proposed: ruleRows.filter((r) => r.status === "proposed").map((r) => r.text),
    },
    monid: {
      runs: monid?.runs ?? 0,
      spentUsd: Number(monid?.spent ?? 0),
      lastRun: monid?.lastRun ? new Date(monid.lastRun) : null,
    },
    postsTracked: ownPosts.length,
    daily: dailySeries(dayRows, now),
  };
}

/** Connected providers; any failure (not built yet, DB hiccup) reads as "not connected". */
async function safeConnections(creatorId: string): Promise<Connection[]> {
  try {
    return await listConnections(creatorId);
  } catch {
    return [];
  }
}

/** The Reel state of one draft, from reel_status, video_url and the Reel plan. */
export function reelOf(r: {
  reel: unknown;
  videoUrl: string | null;
  reelStatus: string | null;
}): Pick<IdeaRow, "reel" | "videoUrl"> {
  const videoUrl = safeHttpUrl(r.videoUrl);
  if (videoUrl) return { reel: "ready", videoUrl };
  if (r.reelStatus === "queued" || r.reelStatus === "running") return { reel: "making", videoUrl };
  if (r.reelStatus === "failed") return { reel: "failed", videoUrl };
  return { reel: r.reel ? "planned" : "none", videoUrl };
}

/** Revokes every live Claude token for this creator. Claude asks them to reconnect next time. */
export async function disconnectClaude(creatorId: string): Promise<number> {
  const t = schema.oauthTokens;
  const rows = await db()
    .update(t)
    .set({ revokedAt: new Date() })
    .where(and(eq(t.creatorId, creatorId), isNull(t.revokedAt)))
    .returning({ kind: t.kind });
  return rows.length;
}
