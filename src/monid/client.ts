/**
 * createMonidClient (behind monidFor): the creator's Monid client. Cache first, then each endpoint in the chain with
 * fallbacks, one ledger row per attempt, and an upsert of the creator's own posts.
 */
import { createHash } from "node:crypto";
import { Handle, type Platform, type Post, type Trend } from "@/core/contracts";
import { db as defaultDb } from "@/db/client";
import {
  cleanHashtag,
  cleanKeyword,
  type EndpointSpec,
  IG_HASHTAG,
  IG_USER_POSTS,
  LIMITS,
  type TopicArgs,
  type UserArgs,
  X_SEARCH,
  X_USER_POSTS,
  xTrendQuery,
} from "./adapters";
import { looksLikeGiveaway } from "./normalize";
import { canFallBack, type RunErrorKind, runEndpoint } from "./run";
import {
  cacheGetMany,
  cacheKey,
  cachePut,
  canonicalJson,
  recordCall,
  spentTodayUsd,
  upsertPosts,
} from "./store";
import type { MonidClient, MonidCtx, MonidDeps } from "./types";

export const DEFAULT_DEADLINE_MS = 60_000;
/** Do not start a fallback with less time than this left. */
const MIN_ATTEMPT_MS = 3_000;
/**
 * Idempotency keys are stable for 10 minutes. A repeat within that window gets the same run
 * instead of a new charge, and a slow free run (sft, about a minute) that outlived one tool call is
 * picked up by the next call instead of being started again.
 */
const IDEMPOTENCY_WINDOW_MS = 10 * 60_000;

const DEFAULT_LIMIT = { x: 20, instagram: 12 } as const;
const MAX_LIMIT = { x: 40, instagram: LIMITS.igUserPostsFree } as const;
const DEFAULT_TREND_LIMIT = 8;

type Failure = { kind: RunErrorKind | "unrecognized"; reason?: string };
type ChainResult =
  | { status: "ok"; posts: Post[]; provider: string; endpoint: string }
  | { status: "not_found" }
  | { status: "failed"; failure: Failure };

export function idempotencyKey(
  creatorId: string,
  spec: { provider: string; endpoint: string; maxCost: number },
  body: unknown,
  nowMs: number,
): string {
  const window = Math.floor(nowMs / IDEMPOTENCY_WINDOW_MS);
  const digest = createHash("sha256")
    .update(canonicalJson([creatorId, spec.provider, spec.endpoint, body, spec.maxCost, window]))
    .digest("hex");
  return `june-${digest.slice(0, 48)}`;
}

/** Engagement (likes + 2·comments + 3·shares) discounted by age: a 3-day-old post counts half. */
export function heatOf(p: Post, nowMs: number): number {
  const engagement = p.metrics.likes + 2 * p.metrics.comments + 3 * p.metrics.shares;
  const ageDays = Math.max(0, (nowMs - Date.parse(p.postedAt)) / 86_400_000);
  return Math.round((engagement / (1 + ageDays / 3)) * 100) / 100;
}

/** Plain-language warning for the creator. Never includes provider text. */
export function warningFor(platform: Platform, what: "posts" | "trends", failure: Failure): string {
  const p = platform === "x" ? "x" : "instagram";
  switch (failure.kind) {
    case "unauthorized":
      return "Monid stopped accepting June's sign-in; reconnect Monid in the June dashboard";
    case "forbidden":
      return "Your Monid key can't run endpoints (missing runs:create or runs:get scope); make a new key at app.monid.ai and reconnect June";
    case "insufficient_funds":
      return "Your Monid credit ran out (top up at app.monid.ai)";
    case "blocked":
      return `${p}: a Monid budget or run cap blocked the run${failure.reason ? ` (${failure.reason.slice(0, 140)})` : ""}`;
    case "rate_limited":
      return `${p}: Monid is rate-limiting requests; try again in a minute`;
    case "free_quota_used":
      return `${p}: Monid's free quota is used up for now; try again later`;
    case "not_found":
      return `${p}: that account wasn't found or is private`;
    case "pending":
    case "timed_out":
      return platform === "instagram" && what === "posts"
        ? "instagram: your posts are still loading (Monid's free Instagram source takes about a minute); ask again shortly"
        : `${p}: Monid took too long; ask again in a minute`;
    default:
      return `${p}: couldn't fetch ${what === "posts" ? "posts" : "trends"} from Monid right now`;
  }
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, Math.floor(n)));
}

function joinWarnings(list: (string | undefined)[]): string | undefined {
  const uniq = [...new Set(list.filter((w): w is string => !!w))];
  return uniq.length ? uniq.join("; ").slice(0, 300) : undefined;
}

/** monidFor's implementation, with injectable db, fetch and clock (tests use this directly). */
export function createMonidClient(ctx: MonidCtx, deps: MonidDeps = {}): MonidClient {
  const now = deps.now ?? Date.now;
  const budget = deps.deadlineMs ?? DEFAULT_DEADLINE_MS;
  const getDb = () => deps.db ?? defaultDb();

  /** Cache and ledger are best effort: a database hiccup must not hide data the creator paid for. */
  async function quietly(label: string, work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (err) {
      console.error(`[monid] ${label} failed: ${err instanceof Error ? err.message : "unknown"}`);
    }
  }

  async function fetchChain<A>(
    chain: EndpointSpec<A>[],
    args: A,
    deadline: number,
  ): Promise<ChainResult> {
    const attempts = chain.map((spec) => {
      const body = spec.body(args);
      return { spec, body, key: cacheKey(spec.provider, spec.endpoint, body) };
    });

    let cached = new Map<string, Post[]>();
    await quietly("cache read", async () => {
      cached = await cacheGetMany(
        getDb(),
        attempts.map((a) => a.key),
        now(),
      );
    });
    for (const a of attempts) {
      const hit = cached.get(a.key);
      if (!hit) continue;
      await quietly("ledger", () =>
        recordCall(
          getDb(),
          {
            creatorId: ctx.creatorId,
            provider: a.spec.provider,
            endpoint: a.spec.endpoint,
            status: "CACHED",
            runId: null,
            costUsd: 0,
            cached: true,
          },
          now(),
        ),
      );
      return { status: "ok", posts: hit, provider: a.spec.provider, endpoint: a.spec.endpoint };
    }

    let failure: Failure = { kind: "failed" };
    for (const [i, a] of attempts.entries()) {
      if (i > 0 && deadline - now() < MIN_ATTEMPT_MS) break;
      const outcome = await (deps.runner ?? runEndpoint)(
        {
          provider: a.spec.provider,
          endpoint: a.spec.endpoint,
          input: { body: a.body },
          maxCost: a.spec.maxCost,
        },
        {
          apiKey: ctx.apiKey,
          idempotencyKey: idempotencyKey(ctx.creatorId, a.spec, a.body, now()),
          deadline,
          fetch: deps.fetch,
          baseUrl: deps.baseUrl,
          now,
          sleep: deps.sleep,
        },
      );
      await quietly("ledger", () =>
        recordCall(
          getDb(),
          {
            creatorId: ctx.creatorId,
            provider: a.spec.provider,
            endpoint: a.spec.endpoint,
            status: outcome.status,
            runId: outcome.runId,
            costUsd: outcome.costUsd,
            cached: false,
          },
          now(),
        ),
      );

      if (outcome.ok) {
        const norm = a.spec.normalize(outcome.output, args);
        if (norm.status === "not_found") return { status: "not_found" };
        if (norm.status === "unrecognized") {
          failure = { kind: "unrecognized" };
          continue;
        }
        await quietly("cache write", () =>
          cachePut(
            getDb(),
            {
              key: a.key,
              provider: a.spec.provider,
              endpoint: a.spec.endpoint,
              posts: norm.posts,
            },
            now(),
          ),
        );
        return {
          status: "ok",
          posts: norm.posts,
          provider: a.spec.provider,
          endpoint: a.spec.endpoint,
        };
      }
      if (outcome.kind === "not_found") return { status: "not_found" };
      failure = { kind: outcome.kind, reason: outcome.reason };
      if (!canFallBack(outcome.kind)) break;
    }
    return { status: "failed", failure };
  }

  return {
    async userPosts(platform, handle, opts) {
      const h = Handle.safeParse(handle);
      if (!h.success) {
        return {
          posts: [],
          warning: `${platform}: that handle doesn't look right (letters, numbers, dot or underscore only)`,
        };
      }
      const limit = clamp(opts?.limit ?? DEFAULT_LIMIT[platform], 1, MAX_LIMIT[platform]);
      const args: UserArgs = { handle: h.data, limit };
      const chain = platform === "x" ? X_USER_POSTS : IG_USER_POSTS;
      const res = await fetchChain(chain, args, now() + budget);
      if (res.status === "not_found") {
        return { posts: [], warning: warningFor(platform, "posts", { kind: "not_found" }) };
      }
      if (res.status === "failed") {
        return { posts: [], warning: warningFor(platform, "posts", res.failure) };
      }
      const posts = res.posts
        .filter((p) => p.kind !== "repost")
        .sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt))
        .slice(0, limit);
      await quietly("posts upsert", () => upsertPosts(getDb(), ctx.creatorId, posts, now()));
      return { posts };
    },

    async trends(platform, topics, opts) {
      const limit = clamp(opts?.limit ?? DEFAULT_TREND_LIMIT, 1, 20);
      const clean = platform === "x" ? cleanKeyword : cleanHashtag;
      const picked = [...new Set(topics.map(clean).filter(Boolean))].slice(0, LIMITS.topics);
      if (picked.length === 0) return { trends: [] };

      const start = now();
      const deadline = start + budget;
      const chain = platform === "x" ? X_SEARCH : IG_HASHTAG;
      const results = await Promise.all(
        picked.map(async (topic) => {
          const args: TopicArgs = { topic: platform === "x" ? xTrendQuery(topic, start) : topic };
          return { topic, res: await fetchChain(chain, args, deadline) };
        }),
      );

      const own = opts?.excludeAuthor?.replace(/^@/, "").toLowerCase() || null;
      const perTopic: Trend[][] = results.map(({ topic, res }) => {
        if (res.status !== "ok") return [];
        const label = platform === "instagram" ? `#${topic}` : topic;
        return res.posts
          .filter((p) => p.kind !== "repost")
          .filter((p) => !own || p.author.toLowerCase() !== own)
          .filter((p) => !looksLikeGiveaway(p.text))
          .map((p) => ({ platform, topic: label, heat: heatOf(p, start), example: p }))
          .sort((a, b) => b.heat - a.heat);
      });

      // Round-robin across topics so every topic is represented, then rank by heat.
      const trends: Trend[] = [];
      const seen = new Set<string>();
      const longest = Math.max(...perTopic.map((l) => l.length));
      for (let i = 0; i < longest && trends.length < limit; i++) {
        for (const list of perTopic) {
          const t = list[i];
          if (!t || seen.has(t.example.id)) continue;
          seen.add(t.example.id);
          trends.push(t);
          if (trends.length >= limit) break;
        }
      }
      trends.sort((a, b) => b.heat - a.heat);

      const warning = joinWarnings(
        results.map(({ res }) =>
          res.status === "failed" ? warningFor(platform, "trends", res.failure) : undefined,
        ),
      );
      return warning ? { trends, warning } : { trends };
    },

    spentTodayUsd() {
      return spentTodayUsd(getDb(), ctx.creatorId, now());
    },
  };
}
