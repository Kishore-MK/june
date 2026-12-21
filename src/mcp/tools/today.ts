/**
 * june_today: the context bundle (plans/03). Loads the creator's voice and rules, fetches their
 * posts and niche trends through Monid in parallel, runs the learn engine, and tells Claude what to
 * do next, including whether to ask the format first (plans/13). A failing platform becomes a
 * warning; it never fails the whole call.
 */
import { and, desc, eq, gte, isNotNull, isNull, ne } from "drizzle-orm";
import { isConnected } from "@/connect";
import {
  type FormatState,
  type Platform,
  type Post,
  Post as PostSchema,
  TodayInput,
  type TodayOutput,
  type TodayProfile,
  type Trend,
  Trend as TrendSchema,
  type TrendSummary,
} from "@/core/contracts";
import { drafts } from "@/db/schema";
import { formatState } from "@/formats/state";
import {
  findObservation,
  matchDrafts,
  platformMedians,
  recentSummaries,
  trimText,
  vsMedian,
} from "@/learn";
import type { MonidClient } from "@/monid";
import { loadProfileRow, onboardingView, type ProfileRow, refreshProfileStats } from "@/profile";
import { type CreatorRecord, fail, ok, RECONNECT, type ToolCtx, type ToolResult } from "../ctx";
import { fitToday } from "./budget";
import { loadContentFormats } from "./format";
import { buildNext, nextFormat } from "./next";
import { isProfileConfirmed } from "./profile-save";
import { activeRules, creatorHandles, decidedKeys, loadVoice } from "./queries";

/** Drafts shown in the last 14 days are checked against fresh posts (plans/04). */
export const MATCH_WINDOW_DAYS = 14;
export const RECENT_LIMIT = 12;
/** On first visit the model writes the voice profile from `recent`, so it gets more samples. */
export const RECENT_LIMIT_FIRST_VISIT = 16;
export const TRENDS_LIMIT = 6;
const POSTS_PER_FETCH: Record<Platform, number> = { x: 20, instagram: 12 };
/** plans/06: at most 2 searches per platform per visit keeps a cold visit near $0.01. */
const TREND_TOPICS_PER_PLATFORM = 2;
const TRENDS_PER_FETCH = 8;
const MAX_WARNINGS = 5;

function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  return msg.trim() || "unavailable";
}

/** Strips anything that could be a credential out of a provider message before it reaches Claude. */
export function redact(message: string, secret: string): string {
  let out = message;
  if (secret.length >= 8) out = out.split(secret).join("[redacted]");
  return out.replace(/Bearer\s+\S+/gi, "Bearer [redacted]");
}

function validPosts(posts: unknown, platform: Platform): Post[] {
  if (!Array.isArray(posts)) return [];
  return posts.flatMap((p) => {
    const r = PostSchema.safeParse(p);
    return r.success && r.data.platform === platform ? [r.data] : [];
  });
}

/**
 * Hottest trends first, but topics take turns so one hot hashtag cannot fill every slot.
 * Duplicate example posts are dropped.
 */
export function trendSummaries(trends: Trend[], limit = TRENDS_LIMIT): TrendSummary[] {
  const seen = new Set<string>();
  const groups = new Map<string, Trend[]>();
  for (const t of trends) {
    const r = TrendSchema.safeParse(t);
    if (!r.success) continue;
    const example = `${r.data.platform}:${r.data.example.id}`;
    if (seen.has(example)) continue;
    seen.add(example);
    const key = `${r.data.platform}:${r.data.topic.toLowerCase()}`;
    groups.set(key, [...(groups.get(key) ?? []), r.data]);
  }
  const queues = [...groups.values()]
    .map((g) => g.sort((a, b) => b.heat - a.heat))
    .sort((a, b) => (b[0]?.heat ?? 0) - (a[0]?.heat ?? 0));
  const picked: Trend[] = [];
  while (picked.length < limit && queues.some((q) => q.length > 0)) {
    for (const q of queues) {
      const next = q.shift();
      if (next && picked.length < limit) picked.push(next);
    }
  }
  return picked
    .sort((a, b) => b.heat - a.heat)
    .map((t) => ({
      platform: t.platform,
      topic: trimText(t.topic, 80),
      heat: Math.round(t.heat * 100) / 100,
      exampleText: trimText(t.example.text, 220),
      exampleUrl: t.example.url,
    }));
}

/** Runs `fn` as a promise, so a synchronous throw becomes a rejection for allSettled. */
async function attempt<T>(fn: () => Promise<T> | T): Promise<T> {
  return fn();
}

const defaultMonidConnected = (creatorId: string) => isConnected(creatorId, "monid");

/** The creator's profile for Claude: computed stats plus their onboarding answers. */
export function profileBlock(row: ProfileRow | null, hasPosts: boolean): TodayProfile {
  const stats = row?.stats ?? null;
  const onboarding = onboardingView(row?.onboarding);
  const note =
    stats && (stats.x || stats.instagram)
      ? "From their own posts; weekdays and hours are UTC. Match their cadence, length and style."
      : onboarding
        ? "No posts to learn from yet: write from their onboarding answers."
        : hasPosts
          ? undefined
          : "No posts or onboarding answers yet: ask about their niche and goal in one line.";
  return note ? { stats, onboarding, note } : { stats, onboarding };
}

/** Monid isn't connected and there is no legacy key: no data, so no ideas from guesses. */
function notConnected(
  ctx: ToolCtx,
  s: {
    creator: { xHandle: string | null; igHandle: string | null };
    voice: TodayOutput["voice"];
    rules: TodayOutput["rules"];
    profileRow: ProfileRow | null;
    format: FormatState;
  },
): ToolResult<TodayOutput> {
  const link = ctx.dashboardUrl();
  const out = fitToday({
    creator: { x: s.creator.xHandle, instagram: s.creator.igHandle },
    needsVoice: s.voice === null,
    voice: s.voice,
    rules: s.rules,
    recent: [],
    trends: [],
    observation: null,
    postedFromJune: [],
    warnings: ["monid: not connected, so June can't see their posts or trends"],
    spentTodayUsd: 0,
    next: trimText(
      `June can't read their posts yet because Monid isn't connected. Tell the creator: "Connect Monid in your June dashboard: ${link}" (one click, sign in with Monid, no key). Don't write ideas from guesses; once they've connected, call june_today again.`,
      600,
    ),
    profile: profileBlock(s.profileRow, false),
    profileConfirmed: isProfileConfirmed(s.profileRow?.onboarding),
    format: s.format,
  });
  return ok(out, JSON.stringify(out));
}

export async function juneToday(ctx: ToolCtx, input: unknown): Promise<ToolResult<TodayOutput>> {
  const parsed = TodayInput.safeParse(input ?? {});
  if (!parsed.success) {
    return fail(
      "`focus` must be a short phrase of at most 200 characters. Call june_today again with a shorter focus, or with no arguments.",
    );
  }

  const { db, creatorId } = ctx;
  // Existence is checked with a plain query, so a database error surfaces as an internal error
  // while an unknown creator gets the reconnect hint.
  const handles = await creatorHandles(db, creatorId);
  if (!handles) return fail(RECONNECT);
  // Legacy creators have a Monid key; everyone else connects Monid in the dashboard. A key that
  // is missing or no longer decrypts just means "no key".
  let apiKey: string | null = null;
  try {
    const loaded: CreatorRecord | null = await ctx.loadCreator(creatorId);
    if (loaded && loaded.id !== creatorId) return fail(RECONNECT);
    apiKey = loaded?.monidApiKey || null;
  } catch {
    apiKey = null;
  }
  const creator = { id: creatorId, xHandle: handles.x, igHandle: handles.instagram };
  const [voice, rules, decided, profileRow, contentFormats] = await Promise.all([
    loadVoice(db, creatorId),
    activeRules(db, creatorId),
    decidedKeys(db, creatorId),
    loadProfileRow(db, creatorId),
    loadContentFormats(db, creatorId),
  ]);
  // Ask the format until the creator has a default, except within 6 h of a pick (plans/13).
  const format = formatState(contentFormats, ctx.now());

  const warnings: string[] = [];
  const warn = (label: string, message: string) => {
    const text = redact(message, apiKey ?? "");
    // Monid client warnings already start with the platform ("x: …"): don't label them twice.
    const platform = label.split(" ")[0] ?? label;
    const labelled = text.toLowerCase().startsWith(`${platform}:`) ? text : `${label}: ${text}`;
    const w = trimText(labelled, 160);
    if (!warnings.includes(w)) warnings.push(w);
  };

  const hasHandles = Boolean(creator.xHandle || creator.igHandle);
  let connected = false;
  if (hasHandles && !apiKey) {
    try {
      connected = await (ctx.monidConnected ?? defaultMonidConnected)(creatorId);
    } catch {
      connected = false;
    }
    if (!connected) {
      return notConnected(ctx, { creator, voice, rules, profileRow, format });
    }
  }
  let monid: MonidClient | null = null;
  if (hasHandles) {
    try {
      monid = apiKey
        ? ctx.monidFor({ creatorId, apiKey })
        : ctx.monidFor({ creatorId, apiKey: "", via: "connection" });
    } catch (e) {
      warn("monid", errorText(e));
    }
  }

  const xTopics = (voice?.keywords ?? []).slice(0, TREND_TOPICS_PER_PLATFORM);
  const igTopics = (voice?.hashtags.length ? voice.hashtags : (voice?.keywords ?? [])).slice(
    0,
    TREND_TOPICS_PER_PLATFORM,
  );
  const m = monid;
  const [xPosts, igPosts, xTrends, igTrends, spent] = await Promise.allSettled([
    attempt(() =>
      m && creator.xHandle ? m.userPosts("x", creator.xHandle, { limit: POSTS_PER_FETCH.x }) : null,
    ),
    attempt(() =>
      m && creator.igHandle
        ? m.userPosts("instagram", creator.igHandle, { limit: POSTS_PER_FETCH.instagram })
        : null,
    ),
    attempt(() =>
      m && creator.xHandle && xTopics.length > 0
        ? m.trends("x", xTopics, { limit: TRENDS_PER_FETCH, excludeAuthor: creator.xHandle })
        : null,
    ),
    attempt(() =>
      m && creator.igHandle && igTopics.length > 0
        ? m.trends("instagram", igTopics, {
            limit: TRENDS_PER_FETCH,
            excludeAuthor: creator.igHandle,
          })
        : null,
    ),
    attempt(() => (m ? m.spentTodayUsd() : 0)),
  ]);

  const posts: Post[] = [];
  for (const [platform, res] of [
    ["x", xPosts],
    ["instagram", igPosts],
  ] as const) {
    if (res.status === "rejected") warn(platform, errorText(res.reason));
    else if (res.value) {
      if (res.value.warning) warn(platform, res.value.warning);
      posts.push(...validPosts(res.value.posts, platform));
    }
  }

  const rawTrends: Trend[] = [];
  for (const [platform, res] of [
    ["x", xTrends],
    ["instagram", igTrends],
  ] as const) {
    if (res.status === "rejected") warn(`${platform} trends`, errorText(res.reason));
    else if (res.value) {
      if (res.value.warning) warn(`${platform} trends`, res.value.warning);
      rawTrends.push(...(Array.isArray(res.value.trends) ? res.value.trends : []));
    }
  }
  const trends = trendSummaries(rawTrends);

  // New posts: recompute the creator's profile stats (stored for the dashboard and next visits).
  let profileRowNow = profileRow;
  if (posts.length > 0) {
    try {
      const stats = await refreshProfileStats(db, creatorId, ctx.now().getTime(), {
        fresh: posts,
        previous: profileRow?.stats ?? null,
      });
      profileRowNow = { onboarding: profileRow?.onboarding ?? null, stats, updatedAt: ctx.now() };
    } catch (e) {
      console.error(`[june] profile stats failed: ${e instanceof Error ? e.name : "error"}`);
    }
  }

  const observation = findObservation(posts, decided, {
    trendTopics: trends.map((t) => t.topic),
  });

  // Posted-from-June: match recent open drafts against fresh posts, then report every matched
  // draft whose post is in this fetch, with how it did against the platform median.
  const now = ctx.now();
  const medians = platformMedians(posts);
  const postedFromJune: TodayOutput["postedFromJune"] = [];
  if (posts.length > 0) {
    const since = new Date(now.getTime() - MATCH_WINDOW_DAYS * 86_400_000);
    const [open, taken] = await Promise.all([
      db
        .select({
          id: drafts.id,
          xText: drafts.xText,
          igCaption: drafts.igCaption,
          createdAt: drafts.createdAt,
        })
        .from(drafts)
        .where(
          and(
            eq(drafts.creatorId, creatorId),
            gte(drafts.createdAt, since),
            isNull(drafts.matchedPostId),
            ne(drafts.status, "posted"),
          ),
        ),
      db
        .select({ platform: drafts.matchedPlatform, postId: drafts.matchedPostId })
        .from(drafts)
        .where(and(eq(drafts.creatorId, creatorId), isNotNull(drafts.matchedPostId))),
    ]);
    const takenKeys = new Set(taken.map((t) => `${t.platform}:${t.postId}`));
    const matches = matchDrafts(
      open,
      posts.filter((p) => !takenKeys.has(`${p.platform}:${p.id}`)),
    );
    for (const match of matches) {
      await db
        .update(drafts)
        .set({
          status: "posted",
          matchedPlatform: match.platform,
          matchedPostId: match.postId,
          updatedAt: now,
        })
        .where(
          and(
            eq(drafts.id, match.draftId),
            eq(drafts.creatorId, creatorId),
            isNull(drafts.matchedPostId),
          ),
        );
    }

    const posted = await db
      .select({ id: drafts.id, platform: drafts.matchedPlatform, postId: drafts.matchedPostId })
      .from(drafts)
      .where(
        and(
          eq(drafts.creatorId, creatorId),
          eq(drafts.status, "posted"),
          isNotNull(drafts.matchedPostId),
        ),
      )
      .orderBy(desc(drafts.updatedAt))
      .limit(20);
    const byKey = new Map(posts.map((p) => [`${p.platform}:${p.id}`, p]));
    for (const row of posted) {
      const p = byKey.get(`${row.platform}:${row.postId}`);
      if (p && postedFromJune.length < 5) {
        postedFromJune.push({
          draftId: row.id,
          platform: p.platform,
          vsMedian: vsMedian(p.metrics, medians[p.platform]),
        });
      }
    }
  }

  const needsVoice = voice === null;
  const recent = recentSummaries(posts, needsVoice ? RECENT_LIMIT_FIRST_VISIT : RECENT_LIMIT);
  const spentTodayUsd =
    spent.status === "fulfilled" && Number.isFinite(spent.value)
      ? Math.max(0, Math.round(spent.value * 10_000) / 10_000)
      : 0;

  const out = fitToday({
    creator: { x: creator.xHandle, instagram: creator.igHandle },
    needsVoice,
    voice,
    rules,
    recent,
    trends,
    observation,
    postedFromJune,
    warnings: warnings.slice(0, MAX_WARNINGS),
    spentTodayUsd,
    next: buildNext({
      hasHandles,
      needsVoice,
      hasRecent: recent.length > 0,
      hasTrends: trends.length > 0,
      hasObservation: observation !== null,
      postedFromJune: postedFromJune.length,
      hasFocus: Boolean(parsed.data.focus?.trim()),
      hasOnboarding: onboardingView(profileRow?.onboarding) !== null,
      platforms: { x: Boolean(creator.xHandle), instagram: Boolean(creator.igHandle) },
      format: nextFormat(format),
    }),
    profile: profileBlock(profileRowNow, posts.length > 0),
    profileConfirmed: isProfileConfirmed(profileRowNow?.onboarding),
    format,
  });

  // The model-facing text mirrors structuredContent: hosts differ in which of the two they show
  // the model, and the MCP spec asks tools with structured output to include it as text too.
  return ok(out, JSON.stringify(out));
}
