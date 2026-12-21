/**
 * Endpoint adapters: what June sends to each Monid endpoint and how its output becomes `Post[]`.
 * Each chain is primary → fallback (plans/06-monid.md).
 *
 * Sources and verification status (see the PR's "Verified vs unverified endpoint shapes"):
 * - Provider/endpoint names, method (all POST), price and output field lists: Monid's public cards,
 *   https://api.monid.ai/public/v1/providers/{provider}/endpoints/{endpoint} (fetched 2026-12-20).
 * - Input names: checked against `POST /v1/inspect` for every endpoint below (2026-12-21).
 * - Output shapes: checked against one real Monid run per endpoint (2026-12-21); trimmed copies are
 *   in fixtures/real/. The readers still accept a few envelopes, and anything unrecognized falls back.
 * - AnyAPI endpoints get `max_cost_usd` in the body. Without it AnyAPI caps the call at one route's
 *   listed price (or the dearest healthy route's, which Monid then refuses against `maxCost`), and a
 *   busy cheapest route fails the run instead of failing over (seen 2026-12-21).
 */
import type { Post } from "@/core/contracts";
import {
  dedupe,
  igKind,
  igPostUrl,
  igShortcode,
  isRecord,
  rowsAt,
  safeUrl,
  str,
  toIso,
  toPost,
  xKind,
  xPostUrl,
} from "./normalize";

export type Normalized =
  | { status: "ok"; posts: Post[] }
  /** The account does not exist, is private or is suspended. */
  | { status: "not_found" }
  /** The output did not match any shape we know: try the next endpoint. */
  | { status: "unrecognized" };

export interface EndpointSpec<A> {
  provider: string;
  endpoint: string;
  /** USD cap sent as `maxCost`. */
  maxCost: number;
  /** Listed price, for cost estimates and docs. */
  price: string;
  /** Sent as `input.body` (every endpoint here is `method: POST` on its card). */
  body(args: A): Record<string, unknown>;
  normalize(output: unknown, args: A): Normalized;
}

export interface UserArgs {
  /** Normalized handle (no @, lowercase). */
  handle: string;
  limit: number;
}

export interface TopicArgs {
  /** X: a search query built from a keyword. Instagram: a hashtag without '#'. */
  topic: string;
}

/** Result caps that keep a cold "what should I post" session at about $0.01. */
export const LIMITS = {
  /** crawl4ai /x/user-tweets: per call; `limit` default 20, max 100. */
  xUserPostsFallback: 40,
  /** sft /free/instagram/posts: free; `limit` default 12, max 36. */
  igUserPostsFree: 36,
  /** everyinfra /instagram/user_posts: billed per result. */
  igUserPostsPaid: 12,
  /** everyinfra /twitter/search: billed per block of 20 requested rows, so ask for a full block. */
  xSearchPaid: 20,
  /** everyinfra /instagram/hashtag: billed per block of 30 requested rows (one block). */
  igHashtagPaid: 8,
  /** Topics searched per trends() call (keywords on X, hashtags on Instagram). */
  topics: 2,
} as const;

function ok(posts: (Post | null)[]): Normalized {
  const kept = dedupe(posts.filter((p): p is Post => p !== null));
  // Rows came back but none was usable (everyinfra /twitter/search sometimes returns rows with no
  // text, likes or date): treat it as unrecognized so the chain tries the next endpoint.
  if (posts.length > 0 && kept.length === 0) return { status: "unrecognized" };
  return { status: "ok", posts: kept };
}

// AnyAPI wraps every answer as { found, reason?, data } (getanyapi.com/docs/api-reference/*):
// `found: false` is a successful, unbilled "nothing there" answer.
function anyapiRows(output: unknown, key: string): unknown[] | "not_found" | null {
  if (isRecord(output) && output.found === false) return "not_found";
  return rowsAt(output, [["data", key], [key]]);
}

// ---------- X: the creator's posts ----------

function fromAnyapiTweet(t: unknown, handle: string): Post | null {
  if (!isRecord(t)) return null;
  const id = str(t.id);
  const text = str(t.text);
  const author = str(t.authorHandle) || handle;
  return toPost({
    platform: "x",
    id,
    url: safeUrl(t.url) ?? (id ? xPostUrl(author, id) : null),
    author,
    text,
    postedAt: toIso(t.createdUtc),
    kind: xKind({ text, isReply: t.isReply, retweeted: t.retweetedPost }),
    likes: t.likes,
    comments: t.replies,
    shares: (Number(t.retweets) || 0) + (Number(t.quotes) || 0),
    views: t.views,
  });
}

/**
 * anyapi /twitter.user_posts — $0.0003/call (default route), one page of about 20 posts.
 * Input `{ handle, max_cost_usd }` (inspect: `handle` required). Output `output.data.tweets[]`
 * (real run: ~18 tweets, createdUtc = epoch seconds, likes/replies/retweets/quotes/views).
 */
export const anyapiUserPosts: EndpointSpec<UserArgs> = {
  provider: "anyapi",
  endpoint: "/twitter.user_posts",
  maxCost: 0.001,
  price: "$0.0003 per call",
  body: ({ handle }) => ({ handle, max_cost_usd: 0.001 }),
  normalize(output, { handle }) {
    const rows = anyapiRows(output, "tweets");
    if (rows === "not_found") return { status: "not_found" };
    if (!rows) return { status: "unrecognized" };
    return ok(rows.map((t) => fromAnyapiTweet(t, handle)));
  },
};

/**
 * crawl4ai /x/user-tweets — $0.00013/call, no views.
 * Input `{ username, limit }`: crawl4ai.com/tools/x-user-tweets (username required, limit 20/100).
 * Output `rows[]` with id, url, text, likes, retweets, replies, quotes, created (ISO), is_retweet,
 * is_reply, author (display name): crawl4ai docs + Monid card summary.
 */
export const crawl4aiUserTweets: EndpointSpec<UserArgs> = {
  provider: "crawl4ai",
  endpoint: "/x/user-tweets",
  maxCost: 0.0005,
  price: "$0.00013 per call",
  body: ({ handle, limit }) => ({
    username: handle,
    limit: Math.min(limit, LIMITS.xUserPostsFallback),
  }),
  normalize(output, { handle }) {
    const rows = rowsAt(output, [["rows"], ["data", "rows"], ["data"], []]);
    if (!rows) return { status: "unrecognized" };
    return ok(
      rows.map((r) => {
        if (!isRecord(r)) return null;
        const id = str(r.id);
        const text = str(r.text);
        return toPost({
          platform: "x",
          id,
          url: safeUrl(r.url) ?? (id ? xPostUrl(handle, id) : null),
          author: handle,
          text,
          postedAt: toIso(r.created),
          kind: xKind({ text, isRetweet: r.is_retweet, isReply: r.is_reply }),
          likes: r.likes,
          comments: r.replies,
          shares: (Number(r.retweets) || 0) + (Number(r.quotes) || 0),
          views: null,
        });
      }),
    );
  },
};

// ---------- X: niche search ----------

/**
 * anyapi /twitter.search — $0.0004/call, one native page of about 20 tweets.
 * Input `{ query, queryType, max_cost_usd }` (inspect: query required, queryType
 * Latest|Top|Photos|Videos). Output `output.data.items[]` with likeCount, replyCount, retweetCount,
 * quoteCount, viewCount, createdUtc, authorUsername (real run: 25 items, $0.0007, ~15 s).
 */
export const anyapiSearch: EndpointSpec<TopicArgs> = {
  provider: "anyapi",
  endpoint: "/twitter.search",
  maxCost: 0.001,
  price: "$0.0004 per call",
  body: ({ topic }) => ({ query: topic, queryType: "Top", max_cost_usd: 0.001 }),
  normalize(output) {
    const rows = anyapiRows(output, "items");
    if (rows === "not_found") return { status: "ok", posts: [] };
    if (!rows) return { status: "unrecognized" };
    return ok(
      rows.map((t) => {
        if (!isRecord(t)) return null;
        const id = str(t.id);
        const text = str(t.text);
        const author = str(t.authorUsername);
        return toPost({
          platform: "x",
          id,
          url: safeUrl(t.url) ?? (id ? xPostUrl(author, id) : null),
          author,
          text,
          postedAt: toIso(t.createdUtc),
          kind: xKind({ text, isReply: t.isReply, retweeted: t.retweetedPost }),
          likes: t.likeCount,
          comments: t.replyCount,
          shares: (Number(t.retweetCount) || 0) + (Number(t.quoteCount) || 0),
          views: t.viewCount,
        });
      }),
    );
  },
};

/**
 * everyinfra /twitter/search — $0.000792 per block of 20 requested rows.
 * Input `{ keyword, limit }` (inspect: keyword required, accepts X search operators). Output
 * `output.results[]` with like_count, retweet_count, reply_count, quote_count, posted_at (ISO),
 * author_username. Some real runs return rows with only id, url and view_count: `ok()` then falls
 * back.
 */
export const everyinfraSearch: EndpointSpec<TopicArgs> = {
  provider: "everyinfra",
  endpoint: "/twitter/search",
  maxCost: 0.008,
  price: "$0.000792 per result",
  body: ({ topic }) => ({ keyword: topic, limit: LIMITS.xSearchPaid }),
  normalize(output) {
    const rows = rowsAt(output, [["results"], ["data", "results"], ["data"], []]);
    if (!rows) return { status: "unrecognized" };
    return ok(
      rows.map((t) => {
        if (!isRecord(t)) return null;
        const id = str(t.id);
        const text = str(t.text);
        const author = str(t.author_username);
        return toPost({
          platform: "x",
          id,
          url: safeUrl(t.url) ?? (id ? xPostUrl(author, id) : null),
          author,
          text,
          postedAt: toIso(t.posted_at),
          kind: xKind({ text, isRetweet: t.is_repost, isReply: t.is_reply }),
          likes: t.like_count,
          comments: t.reply_count,
          shares: (Number(t.retweet_count) || 0) + (Number(t.quote_count) || 0),
          views: t.view_count,
        });
      }),
    );
  },
};

// ---------- Instagram: the creator's posts ----------

function igId(r: Record<string, unknown>, ...idKeys: string[]): string {
  const fromUrl = igShortcode(r.url);
  if (fromUrl) return fromUrl;
  for (const k of idKeys) {
    const v = str(r[k]);
    if (v) return v;
  }
  return "";
}

/**
 * sft /free/instagram/posts — free (shared 50/hour, 200/day per workspace), about a minute per call.
 * Input `{ handle, limit }` (inspect: handle required, limit 1-36). Output `output.posts[]` with id
 * (shortcode), url, author `{ handle, displayName }`, text, mediaType, likes, comments, views,
 * postedAt (real run: 36 posts, ~23 s, async).
 */
export const sftPosts: EndpointSpec<UserArgs> = {
  provider: "sft",
  endpoint: "/free/instagram/posts",
  maxCost: 0,
  price: "free",
  body: ({ handle, limit }) => ({ handle, limit: Math.min(limit, LIMITS.igUserPostsFree) }),
  normalize(output, { handle }) {
    const rows = rowsAt(output, [
      ["posts"],
      ["data", "posts"],
      ["data"],
      ["results"],
      ["items"],
      [],
    ]);
    if (!rows) return { status: "unrecognized" };
    return ok(rows.map((r) => fromSftRow(r, handle)));
  },
};

function fromSftRow(r: unknown, handle: string, forceKind?: Post["kind"]): Post | null {
  if (!isRecord(r)) return null;
  const id = igId(r, "shortcode", "id");
  return toPost({
    platform: "instagram",
    id,
    url: safeUrl(r.url) ?? (id ? igPostUrl(id) : null),
    author: (isRecord(r.author) ? str(r.author.handle) : str(r.author)) || handle,
    text: str(r.text ?? r.caption),
    postedAt: toIso(r.postedAt ?? r.takenAt ?? r.timestamp),
    kind: forceKind ?? igKind(r.mediaType, r.productType),
    likes: r.likes,
    comments: r.comments,
    shares: r.shares,
    views: r.views ?? r.plays,
  });
}

/**
 * sft /free/instagram/reels — free (same shared quota as /free/instagram/posts), 12 reels a call
 * (monid.ai/free-instagram-mcp: "Caption, author, likes, comments, views and date"). Not yet seen
 * in a real run: rows are read like /free/instagram/posts, under `reels`, `posts` or `items`.
 * Only used for results Claude fetched with the Monid connector.
 */
export const sftReels: EndpointSpec<UserArgs> = {
  provider: "sft",
  endpoint: "/free/instagram/reels",
  maxCost: 0,
  price: "free",
  body: ({ handle, limit }) => ({ handle, limit: Math.min(limit, 12) }),
  normalize(output, { handle }) {
    const rows = rowsAt(output, [
      ["reels"],
      ["posts"],
      ["data", "reels"],
      ["data", "posts"],
      ["data"],
      ["items"],
      ["results"],
      [],
    ]);
    if (!rows) return { status: "unrecognized" };
    return ok(rows.map((r) => fromSftRow(r, handle, "reel")));
  },
};

function fromEveryinfraIg(r: unknown, fallbackAuthor: string): Post | null {
  if (!isRecord(r)) return null;
  const id = igId(r, "post_id", "id");
  return toPost({
    platform: "instagram",
    id,
    url: safeUrl(r.url) ?? (id ? igPostUrl(id) : null),
    author: str(r.author_username) || fallbackAuthor,
    text: str(r.text),
    postedAt: toIso(r.posted_at),
    kind: igKind(r.media_type, r.product_type),
    likes: r.like_count,
    comments: r.comment_count,
    shares: r.share_count ?? r.repost_count,
    views: r.view_count ?? r.play_count,
  });
}

/**
 * everyinfra /instagram/user_posts — $0.000556/result, capped at 12.
 * Input `{ username, limit }`: everyinfra.com/en/instagram-api/user_posts (username required);
 * `limit` from the Monid card ("Supports page_token, limit"). Output `results[]` with post_id
 * (shortcode), media_type (video|image), product_type (clips|carousel_container|feed), like_count,
 * comment_count, view_count, share_count, posted_at (ISO): everyinfra docs.
 */
export const everyinfraUserPosts: EndpointSpec<UserArgs> = {
  provider: "everyinfra",
  endpoint: "/instagram/user_posts",
  maxCost: 0.0067,
  price: "$0.000556 per result",
  body: ({ handle, limit }) => ({
    username: handle,
    limit: Math.min(limit, LIMITS.igUserPostsPaid),
  }),
  normalize(output, { handle }) {
    const rows = rowsAt(output, [["results"], ["data", "results"], ["data"], []]);
    if (!rows) return { status: "unrecognized" };
    return ok(rows.map((r) => fromEveryinfraIg(r, handle)));
  },
};

// ---------- Instagram: hashtags ----------

/**
 * everyinfra /instagram/hashtag — $0.000556 per block of 30 requested rows, 8 reels per hashtag.
 * Input `{ hashtag, results_type: "reels", limit }` (inspect). Output `output.results[]`. It is the
 * fallback because a real run took ~45 s against ~5 s for anyapi.
 */
export const everyinfraHashtag: EndpointSpec<TopicArgs> = {
  provider: "everyinfra",
  endpoint: "/instagram/hashtag",
  maxCost: 0.0045,
  price: "$0.000556 per result",
  body: ({ topic }) => ({ hashtag: topic, results_type: "reels", limit: LIMITS.igHashtagPaid }),
  normalize(output) {
    const rows = rowsAt(output, [["results"], ["data", "results"], ["data"], []]);
    if (!rows) return { status: "unrecognized" };
    return ok(rows.map((r) => fromEveryinfraIg(r, "")));
  },
};

/**
 * anyapi /instagram.hashtag_top_posts — $0.00188/call (kiwi or lynx route).
 * Input `{ hashtag, max_cost_usd }` (inspect). Without `max_cost_usd` the hold is the 100%-uptime
 * route's $0.016 and Monid refuses the run against `maxCost` (seen 2026-12-21).
 * Output `output.data.posts[]` with shortcode, url, caption, likes, comments, reshares, views,
 * createdUtc (epoch s), productType, username (real run: 10 posts, $0.00187, ~5 s).
 */
export const anyapiHashtagTop: EndpointSpec<TopicArgs> = {
  provider: "anyapi",
  endpoint: "/instagram.hashtag_top_posts",
  maxCost: 0.002,
  price: "$0.00188 per call",
  body: ({ topic }) => ({ hashtag: topic, max_cost_usd: 0.002 }),
  normalize(output) {
    const rows = anyapiRows(output, "posts");
    if (rows === "not_found") return { status: "ok", posts: [] };
    if (!rows) return { status: "unrecognized" };
    return ok(
      rows.map((r) => {
        if (!isRecord(r)) return null;
        const id = igId(r, "shortcode", "id");
        return toPost({
          platform: "instagram",
          id,
          url: safeUrl(r.url) ?? (id ? igPostUrl(id) : null),
          author: str(r.username),
          text: str(r.caption),
          postedAt: toIso(r.createdUtc),
          kind: igKind(null, r.productType),
          likes: r.likes,
          comments: r.comments,
          shares: r.reshares,
          views: r.views,
        });
      }),
    );
  },
};

export const X_USER_POSTS = [anyapiUserPosts, crawl4aiUserTweets];
export const X_SEARCH = [anyapiSearch, everyinfraSearch];
export const IG_USER_POSTS = [sftPosts, everyinfraUserPosts];
export const IG_HASHTAG = [anyapiHashtagTop, everyinfraHashtag];

/**
 * X search query for a niche keyword: popular, original posts from the last 7 days.
 * Operators come from the anyapi /twitter.search card (min_faves:, -filter:, since_time: in epoch
 * seconds). since_time is floored to the UTC day so the cache key is stable for a day.
 */
export function xTrendQuery(keyword: string, nowMs: number): string {
  const day = 86_400_000;
  const since = Math.floor((Math.floor(nowMs / day) * day - 7 * day) / 1000);
  return `${keyword} min_faves:20 -filter:replies -filter:retweets -giveaway since_time:${since}`;
}

/** Strips search operators and odd characters from a model-supplied keyword. */
export function cleanKeyword(s: string): string {
  return s
    .replace(/[^\p{L}\p{N}\s#_'-]/gu, " ")
    .replace(/(^|\s)-+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

/** Hashtag without '#', letters, numbers and underscore only. */
export function cleanHashtag(s: string): string {
  return s
    .replace(/^#+/, "")
    .replace(/[^\p{L}\p{N}_]/gu, "")
    .toLowerCase()
    .slice(0, 60);
}
