/**
 * The only file that knows Higgsfield's MCP tool names and arguments. June calls them on the
 * creator's own Higgsfield account through src/connect (OAuth from the June dashboard).
 *
 * Sources (2026-12-21), none of them Higgsfield's own tool schema, so arguments stay in this one
 * mapping until the first real sign-in confirms them:
 * - generate_video takes one `params` object {model, prompt, aspect_ratio, duration, resolution,
 *   medias, count, get_cost}; get_cost returns {cost}; the job comes back "with id, result_url,
 *   cost"; seedance_2_0 allows 9:16 and 4-15 s (out-of-range durations are clamped):
 *   https://github.com/maddoherty23/higgsfield-claude-code/blob/main/skills/higgsfield-mcp/reference.md
 * - Async: submit, get an id, poll; jobs_wait waits up to 15 s per call; statuses queued,
 *   in_progress, completed, failed, nsfw, canceled; failed jobs are not charged; outputs kept 7 days:
 *   https://higgsfield.ai/blog/ai-video-generation-claude-agent-pipeline
 *   https://higgsfield.ai/blog/automate-ai-video-n8n-make
 * - Tool list (generate_video, balance, job status): https://composio.dev/toolkits/higgsfield_mcp
 *
 * Results are parsed defensively: structuredContent first, then JSON in the text blocks, looking for
 * the usual names (id/job_id, status, result_url/url/video_url, cost/credits). Only shapes are ever
 * logged, never values or tokens.
 */

import type { ConnectedToolResult } from "@/connect";
import type { ReelPlan } from "@/core/contracts";

export const HIGGSFIELD = {
  provider: "higgsfield" as const,
  generateTool: "generate_video",
  /**
   * Cost check: estimate_video_cost with the same params where the server has it (handbook
   * capabilities list, 2026-12-07), else generate_video with params.get_cost (reference.md).
   */
  estimateTool: "estimate_video_cost",
  /** Tried in order: the first one Higgsfield knows answers the status check. */
  statusTools: [
    { name: "job_status", args: (jobId: string) => ({ job_id: jobId }) },
    { name: "jobs_wait", args: (jobId: string) => ({ job_ids: [jobId] }) },
  ],
  /** Text-to-video model that takes 9:16 and 4-15 s (reference.md above). */
  model: "seedance_2_0",
  aspectRatio: "9:16",
  resolution: "720p",
  minSeconds: 4,
  maxSeconds: 15,
  /** generate_video_batch and jobs_wait take 1-12 jobs; June makes at most this many clips. */
  maxClips: 12,
  /** Prompt budget for one video: long plans are trimmed shot by shot. */
  maxPromptChars: 2000,
} as const;

export type ReelJobStatus = "queued" | "running" | "done" | "failed";

/** One clip June asks Higgsfield for. */
export interface ClipRequest {
  prompt: string;
  seconds: number;
}

function clampSeconds(n: number): number {
  return Math.max(HIGGSFIELD.minSeconds, Math.min(HIGGSFIELD.maxSeconds, Math.round(n)));
}

const shotsOf = (reel: ReelPlan) => reel.shots ?? [];

/** One video for the older shots-only plan: total of the shot lengths, clamped to the model. */
export function reelSeconds(reel: ReelPlan): number {
  return clampSeconds(shotsOf(reel).reduce((sum, s) => sum + s.seconds, 0));
}

function oneLine(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

/**
 * A timed, shot-by-shot prompt for one vertical video: "0–4s: …, 4–8s: …", with on-screen text
 * noted. When the plan runs longer than the model allows, every shot is scaled to fit.
 */
export function reelPrompt(reel: ReelPlan): string {
  const shots = shotsOf(reel);
  const seconds = reelSeconds(reel);
  const total = shots.reduce((sum, s) => sum + s.seconds, 0) || 1;
  const scale = seconds / total;
  const perShot = Math.max(80, Math.floor((HIGGSFIELD.maxPromptChars - 400) / (shots.length || 1)));
  let start = 0;
  const lines = shots.map((s, i) => {
    const end =
      i === shots.length - 1 ? seconds : Math.min(seconds, Math.round(start + s.seconds * scale));
    const text = s.onScreenText ? ` On-screen text: "${oneLine(s.onScreenText, 80)}".` : "";
    const line = `${start}–${end}s: ${oneLine(s.prompt, perShot)}${text}`;
    start = end;
    return line;
  });
  const head = `Vertical 9:16 Instagram Reel, one continuous ${seconds}-second video, shot by shot. Opening hook: "${oneLine(reel.hook, 120)}".`;
  const audio = reel.audio ? `Audio mood: ${oneLine(reel.audio, 120)}.` : "";
  return oneLineJoin([head, ...lines, audio], HIGGSFIELD.maxPromptChars);
}

function oneLineJoin(parts: string[], max: number): string {
  const text = parts.filter(Boolean).join("\n");
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * What June makes for a plan: each B-roll shot marked "ai" as its own clip when the plan has
 * B-roll (filmed shots and A-roll are the creator's), else one clip from the older `shots`.
 */
export function reelClips(reel: ReelPlan): ClipRequest[] {
  if (reel.broll?.length) {
    return reel.broll
      .filter((b) => b.source === "ai" && b.prompt)
      .slice(0, HIGGSFIELD.maxClips)
      .map((b) => {
        const text = b.onScreenText
          ? ` Leave room for on-screen text: "${oneLine(b.onScreenText, 80)}".`
          : "";
        return {
          prompt: oneLine(
            `Vertical 9:16 B-roll clip for an Instagram Reel. ${b.prompt ?? b.shot}${text}`,
            HIGGSFIELD.maxPromptChars,
          ),
          seconds: clampSeconds(b.seconds),
        };
      });
  }
  if (shotsOf(reel).length) return [{ prompt: reelPrompt(reel), seconds: reelSeconds(reel) }];
  return [];
}

/** generate_video / estimate_video_cost params for one clip. */
export function clipParams(clip: ClipRequest): Record<string, unknown> {
  return {
    model: HIGGSFIELD.model,
    prompt: clip.prompt,
    aspect_ratio: HIGGSFIELD.aspectRatio,
    duration: clip.seconds,
    resolution: HIGGSFIELD.resolution,
    count: 1,
  };
}

/** Arguments for generate_video; getCost asks only for the credit estimate (fallback path). */
export function generateArgs(clip: ClipRequest, getCost: boolean): Record<string, unknown> {
  return { params: { ...clipParams(clip), ...(getCost ? { get_cost: true } : {}) } };
}

/** Job ids are stored on the draft as one comma-separated text value. */
export function joinJobIds(ids: string[]): string {
  return ids.map((id) => id.replace(/,/g, "")).join(",");
}

export function splitJobIds(value: string | null): string[] {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

// ---------- Reading results ----------

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** structuredContent, then every text block that parses as JSON. */
function payloads(result: ConnectedToolResult): unknown[] {
  const out: unknown[] = [];
  if (result.structuredContent !== undefined) out.push(result.structuredContent);
  for (const block of result.content ?? []) {
    if (typeof block.text !== "string") continue;
    const t = block.text.trim();
    if (!t.startsWith("{") && !t.startsWith("[")) continue;
    try {
      out.push(JSON.parse(t));
    } catch {
      // not JSON: ignore
    }
  }
  return out;
}

/** First value under any of `keys`, searching objects and arrays breadth-first (depth ≤ 4). */
function find(values: unknown[], keys: string[], accept: (v: unknown) => boolean): unknown {
  let level: unknown[] = values;
  for (let depth = 0; depth < 5 && level.length; depth++) {
    const next: unknown[] = [];
    for (const v of level) {
      if (Array.isArray(v)) {
        next.push(...v);
        continue;
      }
      if (!isRecord(v)) continue;
      for (const k of keys) if (k in v && accept(v[k])) return v[k];
      next.push(...Object.values(v));
    }
    level = next;
  }
  return undefined;
}

const isText = (v: unknown) => typeof v === "string" && v.trim().length > 0;
const isNumber = (v: unknown) =>
  (typeof v === "number" && Number.isFinite(v)) ||
  (typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim()));
const isHttpUrl = (v: unknown) => typeof v === "string" && /^https?:\/\/\S+$/i.test(v.trim());

export function normalizeStatus(raw: unknown): ReelJobStatus | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().toLowerCase();
  if (["queued", "pending", "created", "submitted", "waiting"].includes(s)) return "queued";
  if (["in_progress", "running", "processing", "generating", "started"].includes(s))
    return "running";
  if (["completed", "complete", "done", "succeeded", "success", "finished"].includes(s))
    return "done";
  if (["failed", "error", "nsfw", "canceled", "cancelled", "blocked", "rejected"].includes(s))
    return "failed";
  return null;
}

export interface ParsedJob {
  jobId: string | null;
  status: ReelJobStatus | null;
  /** Raw status word, for a short failure reason (e.g. "nsfw"). */
  statusWord: string | null;
  resultUrl: string | null;
  credits: number | null;
}

export function parseJob(result: ConnectedToolResult): ParsedJob {
  const values = payloads(result);
  const id = find(values, ["job_id", "jobId", "id", "job_set_id", "request_id"], isText);
  const statusWord = find(values, ["status", "state"], isText);
  const url = find(values, ["result_url", "video_url", "url", "output_url", "raw"], isHttpUrl);
  const cost = find(
    values,
    ["cost", "credits", "credit_cost", "estimated_cost", "price"],
    isNumber,
  );
  return {
    jobId: typeof id === "string" ? id.trim() : null,
    status: normalizeStatus(statusWord),
    statusWord: typeof statusWord === "string" ? statusWord.trim().toLowerCase() : null,
    resultUrl: typeof url === "string" ? url.trim() : null,
    credits: cost === undefined ? null : Number(cost),
  };
}

/** The result's text, one line, short: used as a failure reason. Never contains tokens. */
export function resultReason(result: ConnectedToolResult, max = 160): string {
  const text = (result.content ?? [])
    .map((b) => (typeof b.text === "string" ? b.text : ""))
    .join(" ");
  return oneLine(text, max) || "Higgsfield returned an error";
}

/** The keys of a result, for logs: shapes only, never values. */
export function shapeOf(result: ConnectedToolResult): string {
  const sc = isRecord(result.structuredContent) ? Object.keys(result.structuredContent) : [];
  const blocks = (result.content ?? []).map((b) => b.type).join(",");
  return `isError=${Boolean(result.isError)} structured=[${sc.join(",")}] content=[${blocks}]`;
}

/** True when the server says it has no tool by that name (so the next status tool is tried). */
export function isUnknownTool(result: ConnectedToolResult): boolean {
  return (
    Boolean(result.isError) &&
    /unknown tool|not found|no such tool|invalid tool/i.test(resultReason(result, 400))
  );
}
