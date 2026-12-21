/**
 * june_research's engine: runs a few Monid searches for the creator (free endpoints first), ranks
 * what came back, pulls YouTube transcripts for the top hits and returns compact references,
 * patterns and a fixed guide. A failing source becomes a warning; results are cached ~6 h.
 */
import type { MonidRequest, MonidResult } from "@/monid/for-creator";
import { clean, MAX_REFERENCES, patterns, pickTop, rank, toReference } from "./analyze";
import { researchGuide } from "./guide";
import {
  ResearchInput,
  type ResearchKind,
  type ResearchOutput,
  type ResearchPlatform,
} from "./schema";
import {
  type Candidate,
  type QueryArgs,
  type SourceSpec,
  tiktokSearch,
  xVideoSearch,
  youtubeSearch,
  youtubeTranscript,
} from "./sources";

export type RunMonid = (creatorId: string, req: MonidRequest) => Promise<MonidResult>;

export interface ResearchDeps {
  run: RunMonid;
  now(): Date;
  dashboardUrl(): string;
}

/** Tool results stay under 8k characters (AGENTS.md); leave headroom for the text wrapper. */
export const MAX_RESULT_CHARS = 7800;
export const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX = 200;
const MAX_WARNINGS = 6;
/** Paid calls (X search) stay under one cent per june_research call. */
export const MAX_COST_PER_CALL_USD = 0.01;

const cache = new Map<string, { at: number; out: ResearchOutput }>();

export function clearResearchCache(): void {
  cache.clear();
}

export function cacheKey(kind: ResearchKind, topic: string, platform: ResearchPlatform): string {
  return `${kind}|${topic.trim().toLowerCase().replace(/\s+/g, " ")}|${platform}`;
}

interface Step {
  label: string;
  spec: SourceSpec<QueryArgs>;
  query: string;
}

/** Which searches to run. At most 3 searches + 3 transcripts = 6 free calls (limit: 50/hour). */
export function planSearches(
  kind: ResearchKind,
  topic: string,
  platform: ResearchPlatform,
): Step[] {
  const steps: Step[] = [];
  const any = platform === "any";
  if (kind === "launch") {
    steps.push({ label: "YouTube", spec: youtubeSearch, query: `${topic} launch video` });
    if (!/\b(yc|y combinator)\b/i.test(topic)) {
      steps.push({ label: "YouTube (YC launches)", spec: youtubeSearch, query: "YC launch video" });
    }
    if (any || platform === "x") {
      steps.push({
        label: "X",
        spec: xVideoSearch,
        query: `${topic} launch min_faves:50 -filter:replies`,
      });
    } else if (platform === "instagram") {
      steps.push({ label: "TikTok", spec: tiktokSearch, query: `${topic} launch` });
    }
  } else {
    steps.push({ label: "YouTube Shorts", spec: youtubeSearch, query: `${topic} shorts` });
    if (platform === "x") {
      steps.push({
        label: "X",
        spec: xVideoSearch,
        query: `${topic} min_faves:100 -filter:replies`,
      });
    } else {
      steps.push({ label: "TikTok", spec: tiktokSearch, query: topic });
    }
  }
  return steps;
}

function safeMessage(message: string): string {
  return clean(message.replace(/Bearer\s+\S+/gi, "Bearer [redacted]"), 140);
}

/** Drops the weakest references until the JSON fits. */
export function fitSize(out: ResearchOutput): ResearchOutput {
  const refs = [...(out.references ?? [])];
  let next: ResearchOutput = { ...out, references: refs };
  while (JSON.stringify(next).length > MAX_RESULT_CHARS && refs.length > 0) {
    refs.pop();
    next = { ...out, references: [...refs] };
  }
  return next;
}

export async function research(
  creatorId: string,
  rawInput: unknown,
  deps: ResearchDeps,
): Promise<ResearchOutput> {
  const input = ResearchInput.parse(rawInput);
  const platform = input.platform ?? "any";
  const { kind, topic } = input;
  const key = cacheKey(kind, topic, platform);
  const now = deps.now();
  const hit = cache.get(key);
  if (hit && now.getTime() - hit.at < CACHE_TTL_MS) return { ...hit.out, cached: true, costUsd: 0 };

  const steps = planSearches(kind, topic, platform);
  const warnings: string[] = [];
  let costUsd = 0;
  let calls = 0;

  const results = await Promise.allSettled(
    steps.map((s) =>
      deps.run(creatorId, {
        provider: s.spec.provider,
        endpoint: s.spec.endpoint,
        input: s.spec.input({ query: s.query }),
      }),
    ),
  );

  const candidates: Candidate[] = [];
  for (const [i, r] of results.entries()) {
    const step = steps[i] as Step;
    if (r.status === "rejected") {
      warnings.push(`${step.label} search failed; results below come from the other sources.`);
      continue;
    }
    const res = r.value;
    if (!res.ok) {
      if (res.reason === "not_connected") {
        return {
          needsConnect: "monid",
          url: deps.dashboardUrl(),
          message:
            "Monid isn't connected to June yet. Ask the creator to connect Monid on their June dashboard (link in `url`), then call june_research again.",
        };
      }
      warnings.push(`${step.label} search failed: ${safeMessage(res.message)}`);
      continue;
    }
    calls++;
    costUsd += res.costUsd;
    const rows = step.spec.read(res.output);
    if (rows.length === 0) warnings.push(`${step.label} search returned no usable videos.`);
    candidates.push(...rows);
  }

  const ranked = rank(candidates, now);
  const top = pickTop(ranked, MAX_REFERENCES);

  // Opening lines: transcripts for the top YouTube hits (free; a video without captions is a 404).
  const transcriptFor = top
    .filter((c) => c.platform === "youtube")
    .slice(0, kind === "launch" ? 3 : 2);
  const transcripts = new Map<string, string>();
  const tr = await Promise.allSettled(
    transcriptFor.map((c) =>
      deps.run(creatorId, {
        provider: youtubeTranscript.provider,
        endpoint: youtubeTranscript.endpoint,
        input: youtubeTranscript.input({ videoId: c.id }),
      }),
    ),
  );
  let missingTranscripts = 0;
  for (const [i, r] of tr.entries()) {
    const c = transcriptFor[i] as Candidate;
    if (r.status === "fulfilled" && r.value.ok) {
      calls++;
      costUsd += r.value.costUsd;
      const text = youtubeTranscript.readText(r.value.output);
      if (text) transcripts.set(c.id, text);
      else missingTranscripts++;
    } else missingTranscripts++;
  }
  if (missingTranscripts > 0) {
    warnings.push(
      `${missingTranscripts} of ${transcriptFor.length} YouTube transcripts were unavailable (no captions or a failed call); those references have no hook.`,
    );
  }

  const references = top.map((c, i) => toReference(c, i, transcripts.get(c.id)));
  if (references.length === 0) {
    warnings.push(
      "No reference videos found. Try a broader topic (fewer words), or write the plan from the guide alone.",
    );
  }

  costUsd = Math.round(costUsd * 1e6) / 1e6;
  if (costUsd > 0) console.info(`[june] june_research spent $${costUsd} over ${calls} Monid calls`);
  if (costUsd > MAX_COST_PER_CALL_USD) {
    console.warn(`[june] june_research went over its $${MAX_COST_PER_CALL_USD} budget`);
  }

  const out = fitSize({
    kind,
    topic: clean(topic, 120),
    platform,
    references,
    patterns: patterns(ranked, references, topic),
    guide: researchGuide(kind),
    warnings: warnings.slice(0, MAX_WARNINGS),
    costUsd,
    cached: false,
  });

  if (references.length > 0) {
    if (cache.size >= CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, { at: now.getTime(), out });
  }
  return out;
}
