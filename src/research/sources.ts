/**
 * The Monid endpoints june_research uses, what it sends to each and how each answer becomes
 * `Candidate[]`. Free `sft` endpoints first (50/hour, 200/day shared per workspace).
 *
 * Sources (fetched 2026-12-21):
 * - Public cards: https://api.monid.ai/public/v1/providers/sft/endpoints/free/youtube/search ,
 *   …/free/youtube/transcript , …/free/tiktok/search (provider, path, POST, price $0, output fields).
 * - https://monid.ai/free-youtube-api : search body `{"query": "...", "limit": 10}` (verbatim);
 *   video fields title, channel.name, views, likes, comments, durationSeconds, postedAt, id, url.
 * - https://monid.ai/free-social-media-scraper : TikTok search is keyword search with a sort.
 * - anyapi /twitter.search: input `{ query, queryType: Latest|Top|Photos|Videos, max_cost_usd }`,
 *   output `data.items[]` (inspect + real run, see src/monid/adapters.ts).
 *
 * Not verified (needs `monid inspect` with a key): the TikTok search and transcript input names
 * (`query`, `sortBy`, `url`, `language`) and the top-level key of the sft output envelopes, so the
 * readers accept several envelopes. A wrong guess fails that one source as a warning.
 */
import { isRecord, rowsAt, safeUrl, str, toIso } from "@/monid/normalize";
import type { RefPlatform } from "./schema";

/** One video from any source, before ranking. Text fields are untrusted. */
export interface Candidate {
  platform: RefPlatform;
  id: string;
  title: string;
  url: string;
  views?: number;
  likes?: number;
  postedAt?: string;
  durationSec?: number;
  channel?: string;
  /** Caption / post text (TikTok, X). YouTube's `text` is a description snippet, so it is not kept. */
  caption?: string;
}

export interface SourceSpec<A> {
  provider: string;
  endpoint: string;
  /** Listed price per call, for logs and docs. */
  priceUsd: number;
  input(args: A): Record<string, unknown>;
  read(output: unknown): Candidate[];
}

function count(v: unknown): number | undefined {
  const n = typeof v === "string" ? Number(v.replace(/,/g, "")) : v;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
}

function seconds(v: unknown): number | undefined {
  const n = count(v);
  return n !== undefined && n > 0 && n < 6 * 3600 ? n : undefined;
}

function iso(v: unknown): string | undefined {
  return toIso(v) ?? undefined;
}

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

/** The 11-character id from a YouTube watch / shorts / youtu.be URL, or null. */
export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    let id: string | null = null;
    if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0] ?? null;
    else if (host === "youtube.com") {
      id = u.searchParams.get("v");
      if (!id) {
        const m = u.pathname.match(/^\/(?:shorts|embed|live)\/([^/?#]+)/);
        id = m?.[1] ?? null;
      }
    }
    return id && YT_ID.test(id) ? id : null;
  } catch {
    return null;
  }
}

function authorName(v: unknown): string {
  if (isRecord(v)) return str(v.handle) || str(v.name) || str(v.username) || str(v.uniqueId);
  return str(v);
}

const ENVELOPES = [["videos"], ["results"], ["items"], ["data", "videos"], ["data"], []];

// ---------- YouTube search (sft, free) ----------

export interface QueryArgs {
  query: string;
}

function fromYoutube(r: unknown): Candidate | null {
  if (!isRecord(r)) return null;
  const rawId = str(r.id) || str(r.videoId);
  // A row that carries a URL must carry a safe one; only a missing URL is rebuilt from the id.
  if (str(r.url) && !safeUrl(r.url)) return null;
  const url =
    safeUrl(r.url) ?? (YT_ID.test(rawId) ? `https://www.youtube.com/watch?v=${rawId}` : null);
  if (!url) return null;
  const id = youtubeId(url) ?? rawId;
  const title = str(r.title);
  if (!id || !title) return null;
  const ch = r.channel;
  return {
    platform: "youtube",
    id,
    title,
    url,
    views: count(r.views),
    likes: count(r.likes),
    postedAt: iso(r.postedAt),
    durationSec: seconds(r.durationSeconds),
    channel: isRecord(ch) ? str(ch.name) || str(ch.handle) : str(ch) || undefined,
  };
}

/** sft /free/youtube/search — free; up to 10 videos in relevance order. */
export const youtubeSearch: SourceSpec<QueryArgs> = {
  provider: "sft",
  endpoint: "/free/youtube/search",
  priceUsd: 0,
  input: ({ query }) => ({ query, limit: 10 }),
  read(output) {
    const rows = rowsAt(output, ENVELOPES) ?? [];
    return rows.map(fromYoutube).filter((c): c is Candidate => c !== null);
  },
};

// ---------- TikTok search (sft, free) ----------

function fromTiktok(r: unknown): Candidate | null {
  if (!isRecord(r)) return null;
  const url = safeUrl(r.url);
  const id = str(r.id);
  if (!url || !id) return null;
  const caption = str(r.text);
  const channel = authorName(r.author);
  return {
    platform: "tiktok",
    id,
    title: caption || (channel ? `TikTok by @${channel}` : "TikTok video"),
    url,
    views: count(r.views),
    likes: count(r.likes),
    postedAt: iso(r.postedAt),
    durationSec: seconds(r.durationSeconds),
    channel: channel || undefined,
    caption: caption || undefined,
  };
}

/** sft /free/tiktok/search — free; up to 20 videos, sorted by most liked. */
export const tiktokSearch: SourceSpec<QueryArgs> = {
  provider: "sft",
  endpoint: "/free/tiktok/search",
  priceUsd: 0,
  input: ({ query }) => ({ query, sortBy: "most-liked" }),
  read(output) {
    const rows = rowsAt(output, ENVELOPES) ?? [];
    return rows.map(fromTiktok).filter((c): c is Candidate => c !== null);
  },
};

// ---------- X search, video posts (anyapi, paid: ~$0.0004–0.0007 per call) ----------

export const X_SEARCH_MAX_COST = 0.001;

function fromTweet(t: unknown): Candidate | null {
  if (!isRecord(t)) return null;
  const id = str(t.id);
  const author = str(t.authorUsername);
  if (!/^\d+$/.test(id)) return null;
  const url = safeUrl(t.url) ?? `https://x.com/${author || "i"}/status/${id}`;
  const caption = str(t.text);
  return {
    platform: "x",
    id,
    title: caption || `Post by @${author}`,
    url,
    views: count(t.viewCount),
    likes: count(t.likeCount),
    postedAt: iso(t.createdUtc),
    channel: author || undefined,
    caption: caption || undefined,
  };
}

/** anyapi /twitter.search with queryType "Videos": posts that carry a video. */
export const xVideoSearch: SourceSpec<QueryArgs> = {
  provider: "anyapi",
  endpoint: "/twitter.search",
  priceUsd: 0.0007,
  input: ({ query }) => ({ query, queryType: "Videos", max_cost_usd: X_SEARCH_MAX_COST }),
  read(output) {
    if (isRecord(output) && output.found === false) return [];
    const rows = rowsAt(output, [["data", "items"], ["items"]]) ?? [];
    return rows.map(fromTweet).filter((c): c is Candidate => c !== null);
  },
};

// ---------- YouTube transcript (sft, free) ----------

export interface TranscriptArgs {
  videoId: string;
}

/** sft /free/youtube/transcript — free; videoId, language, text and timed segments. */
export const youtubeTranscript: SourceSpec<TranscriptArgs> & {
  readText(output: unknown): string;
} = {
  provider: "sft",
  endpoint: "/free/youtube/transcript",
  priceUsd: 0,
  input: ({ videoId }) => ({ url: `https://www.youtube.com/watch?v=${videoId}`, language: "en" }),
  read: () => [],
  readText(output) {
    const root = isRecord(output) && isRecord(output.data) ? output.data : output;
    if (!isRecord(root)) return "";
    // Prefer the first segments (the opening seconds); fall back to the full text.
    if (Array.isArray(root.segments) && root.segments.length > 0) {
      const parts: string[] = [];
      for (const s of root.segments) {
        if (!isRecord(s)) continue;
        if (typeof s.startMs === "number" && s.startMs > 20_000) break;
        const t = str(s.text);
        if (t) parts.push(t);
        if (parts.join(" ").split(/\s+/).length > 40) break;
      }
      if (parts.length > 0) return parts.join(" ");
    }
    return str(root.text);
  },
};
