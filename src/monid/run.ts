/**
 * Monid run client: POST https://api.monid.ai/v1/run, poll GET /v1/runs/{runId}, typed outcomes.
 *
 * Request shape (decided from https://monid.ai/openapi.json, components.schemas.RunRequest):
 *   { provider, endpoint, input: { body?, queryParams?, pathParams? }, maxCost }
 * `input` has `additionalProperties: false`, so the flat `input` in the quickstart curl is not the
 * schema. The CLI docs say `-i` is the "Body input JSON string", so the quickstart's flat object is
 * the body. The cookbook's working code sends `input: { queryParams }` because its endpoint is a GET
 * (scrapecreators /reddit/search, `method: GET` on its public card). Every endpoint June uses is
 * `method: POST` on its card, so June sends `input: { body }`.
 *
 * Responses (same spec, paths./v1/run.post.responses):
 * - Sync: the run object; the HTTP status mirrors the provider's (a provider 402 comes back as 502).
 *   COMPLETED means the provider answered: read providerResponse.httpStatus.
 * - Async: 202 with { runId, status }; poll GET /v1/runs/{runId} (needs the runs:get scope).
 * - Refusals: { code, message, errorCode } with 400 MAX_COST_EXCEEDED, 401, 402
 *   WALLET_INSUFFICIENT_FUNDS, 403 INSUFFICIENT_SCOPE, 404, 409 IDEMPOTENCY_KEY_IN_USE,
 *   410 ENDPOINT_RETIRED, 422 IDEMPOTENCY_KEY_REUSED, 429 RATE_LIMITED (Retry-After).
 */
import { randomUUID } from "node:crypto";
import { isRecord } from "./normalize";

export const MONID_API = "https://api.monid.ai";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface RunInput {
  body?: Record<string, unknown>;
  queryParams?: Record<string, unknown>;
  pathParams?: Record<string, unknown>;
}

export interface RunRequest {
  provider: string;
  endpoint: string;
  input: RunInput;
  /** USD cap on the run's estimate. Above it Monid answers 400 MAX_COST_EXCEEDED and charges nothing. */
  maxCost: number;
}

export interface RunOptions {
  apiKey: string;
  /** Sent as the Idempotency-Key header, so a repeat returns the same run instead of a new charge. */
  idempotencyKey: string;
  /** Epoch ms after which we stop waiting (polling included). */
  deadline: number;
  fetch?: FetchLike;
  baseUrl?: string;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export type RunErrorKind =
  | "unauthorized" // 401: key missing, invalid, expired or revoked
  | "forbidden" // 403: key lacks a scope (runs:create / runs:get) or has no workspace
  | "insufficient_funds" // 402 WALLET_INSUFFICIENT_FUNDS
  | "free_quota_used" // FREE_LOOKUPS_USED: the shared free tier is used up
  | "rate_limited" // 429 after one retry
  | "endpoint_retired" // 410 ENDPOINT_RETIRED
  | "max_cost_exceeded" // 400 MAX_COST_EXCEEDED
  | "bad_request" // other 400 (input validation), 404 unknown endpoint, 422
  | "blocked" // 200 BLOCKED: a workspace budget, run cap or wallet control refused the run
  | "not_found" // the provider answered 404 (unknown or private account)
  | "provider_error" // the provider answered non-2xx (incl. 502 = provider's own 402)
  | "failed" // FAILED / STOPPED / Monid 5xx
  | "timed_out" // 408 TIMED_OUT, or our deadline hit before Monid answered
  | "pending" // async run still running at our deadline (resume with the same idempotency key)
  | "network"; // fetch threw before the deadline

export type RunOutcome =
  | {
      ok: true;
      status: "COMPLETED";
      runId: string;
      output: unknown;
      costUsd: number;
      providerStatus: number;
    }
  | {
      ok: false;
      kind: RunErrorKind;
      /** Run status when there is a run, else Monid's errorCode or a short marker. Stored in monid_calls. */
      status: string;
      runId: string | null;
      costUsd: number;
      httpStatus: number | null;
      errorCode: string | null;
      /** BLOCKED only: Monid's explanation, written for the user. */
      reason?: string;
    };

/** Failures where trying the next endpoint in the chain can help. */
export function canFallBack(kind: RunErrorKind): boolean {
  switch (kind) {
    case "endpoint_retired":
    case "max_cost_exceeded":
    case "bad_request":
    case "provider_error":
    case "failed":
    case "timed_out":
    case "rate_limited":
    case "free_quota_used":
    case "network":
      return true;
    default:
      return false;
  }
}

const POLL_DELAYS_MS = [1000, 2000, 3000];
const MAX_RETRY_AFTER_MS = 10_000;
const MAX_IN_USE_RETRIES = 5;

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Monid's spend for the run, in USD: `cost.value`, else the deprecated micro-dollar `billing`. */
export function costOf(body: unknown): number {
  if (!isRecord(body)) return 0;
  const cost = body.cost;
  if (isRecord(cost) && typeof cost.value === "number" && cost.value >= 0) return cost.value;
  const billing = body.billing;
  const rc = isRecord(billing) ? billing.reportedCost : undefined;
  if (isRecord(rc) && typeof rc.value === "number" && rc.value >= 0) {
    if (rc.unit === "MICRO_DOLLAR") return rc.value / 1e6;
    if (rc.unit === "CENT") return rc.value / 100;
    if (rc.unit === "DOLLAR") return rc.value;
  }
  return 0;
}

function isRunBody(body: unknown): body is Record<string, unknown> & {
  runId: string;
  status: string;
} {
  return isRecord(body) && typeof body.runId === "string" && typeof body.status === "string";
}

function fail(
  kind: RunErrorKind,
  status: string,
  extra: Partial<Extract<RunOutcome, { ok: false }>> = {},
): RunOutcome {
  return {
    ok: false,
    kind,
    status,
    runId: null,
    costUsd: 0,
    httpStatus: null,
    errorCode: null,
    ...extra,
  };
}

/** Maps a run object (sync answer or poll result) to an outcome. */
function fromRun(body: Record<string, unknown> & { runId: string; status: string }, http: number) {
  const base = { runId: body.runId, costUsd: costOf(body), httpStatus: http };
  switch (body.status) {
    case "COMPLETED": {
      const pr = body.providerResponse;
      const ps = isRecord(pr) && typeof pr.httpStatus === "number" ? pr.httpStatus : http;
      if (ps >= 200 && ps < 300) {
        return {
          ok: true as const,
          status: "COMPLETED" as const,
          runId: body.runId,
          output: body.output ?? null,
          costUsd: base.costUsd,
          providerStatus: ps,
        };
      }
      return fail(ps === 404 ? "not_found" : "provider_error", "COMPLETED", {
        ...base,
        errorCode: `PROVIDER_${ps}`,
      });
    }
    case "BLOCKED":
      return fail("blocked", "BLOCKED", {
        ...base,
        reason: typeof body.reason === "string" ? body.reason.slice(0, 200) : undefined,
      });
    case "TIMED_OUT":
      return fail("timed_out", "TIMED_OUT", base);
    case "FAILED":
    case "STOPPED":
      return fail("failed", body.status, base);
    default:
      // READY, RUNNING, STOPPING: still in progress.
      return fail("pending", body.status, base);
  }
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/** Retry-After as seconds or an HTTP date; 2 s when absent. */
export function retryAfterMs(res: Response, now: number): number {
  const h = res.headers.get("retry-after");
  if (!h) return 2000;
  const secs = Number(h);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const at = Date.parse(h);
  return Number.isNaN(at) ? 2000 : Math.max(0, at - now);
}

/** Starts one run and waits for it (polling async runs) until it ends or `deadline` passes. */
export async function runEndpoint(req: RunRequest, opts: RunOptions): Promise<RunOutcome> {
  const f = opts.fetch ?? fetch;
  const base = opts.baseUrl ?? MONID_API;
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? realSleep;
  let key = opts.idempotencyKey;
  let rateRetried = false;
  let keyRetried = false;
  let inUse = 0;

  for (;;) {
    const remaining = opts.deadline - now();
    if (remaining <= 0) return fail("timed_out", "DEADLINE");
    let res: Response;
    try {
      res = await f(`${base}/v1/run`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${opts.apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify(req),
        signal: AbortSignal.timeout(remaining),
      });
    } catch {
      return opts.deadline - now() <= 0
        ? fail("timed_out", "DEADLINE")
        : fail("network", "NETWORK_ERROR");
    }
    const body = await readJson(res);

    if (isRunBody(body)) {
      const out = fromRun(body, res.status);
      if (!out.ok && out.kind === "pending") return poll(body.runId, opts, f, base, now, sleep);
      return out;
    }

    const errorCode = isRecord(body) && typeof body.errorCode === "string" ? body.errorCode : null;
    const extra = { httpStatus: res.status, errorCode };
    const status = errorCode ?? `HTTP_${res.status}`;
    if (errorCode === "FREE_LOOKUPS_USED") return fail("free_quota_used", status, extra);

    switch (res.status) {
      case 400:
        return fail(
          errorCode === "MAX_COST_EXCEEDED" ? "max_cost_exceeded" : "bad_request",
          status,
          extra,
        );
      case 401:
        return fail("unauthorized", status, extra);
      case 402:
        return fail("insufficient_funds", status, extra);
      case 403:
        return fail("forbidden", status, extra);
      case 404:
        // Monid's own 404 ("Endpoint not found for provider"); a provider 404 arrives as a run body.
        return fail("bad_request", status, extra);
      case 409:
        // IDEMPOTENCY_KEY_IN_USE: the first request with this key is still starting. Repeat it.
        if (inUse < MAX_IN_USE_RETRIES && opts.deadline - now() > 1000) {
          inUse++;
          await sleep(1000);
          continue;
        }
        return fail("failed", status, extra);
      case 410:
        return fail("endpoint_retired", status, extra);
      case 422:
        // IDEMPOTENCY_KEY_REUSED: the key was used with a different request. Send a fresh one once.
        if (!keyRetried) {
          keyRetried = true;
          key = `${opts.idempotencyKey.slice(0, 200)}:${randomUUID()}`;
          continue;
        }
        return fail("bad_request", status, extra);
      case 429: {
        // Monid refused before running anything (nothing held), so a retry cannot double-charge.
        const wait = Math.min(retryAfterMs(res, now()), MAX_RETRY_AFTER_MS);
        if (!rateRetried && wait < opts.deadline - now() - 500) {
          rateRetried = true;
          await sleep(wait);
          continue;
        }
        return fail("rate_limited", status, extra);
      }
      default:
        return fail("failed", status, extra);
    }
  }
}

async function poll(
  runId: string,
  opts: RunOptions,
  f: FetchLike,
  base: string,
  now: () => number,
  sleep: (ms: number) => Promise<void>,
): Promise<RunOutcome> {
  let lastStatus = "RUNNING";
  for (let i = 0; ; i++) {
    const pending = () => fail("pending", lastStatus, { runId });
    const delay = POLL_DELAYS_MS[Math.min(i, POLL_DELAYS_MS.length - 1)] ?? 3000;
    const remaining = opts.deadline - now();
    if (remaining <= 0) return pending();
    await sleep(Math.min(delay, remaining));
    const left = opts.deadline - now();
    if (left <= 0) return pending();
    let res: Response;
    try {
      res = await f(`${base}/v1/runs/${encodeURIComponent(runId)}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${opts.apiKey}`, Accept: "application/json" },
        signal: AbortSignal.timeout(left),
      });
    } catch {
      continue;
    }
    const body = await readJson(res);
    if (res.ok && isRunBody(body)) {
      const out = fromRun(body, res.status);
      if (out.ok || out.kind !== "pending") return out;
      lastStatus = body.status;
      continue;
    }
    const errorCode = isRecord(body) && typeof body.errorCode === "string" ? body.errorCode : null;
    const extra = { runId, httpStatus: res.status, errorCode };
    const status = errorCode ?? `HTTP_${res.status}`;
    if (res.status === 401) return fail("unauthorized", status, extra);
    if (res.status === 403) return fail("forbidden", status, extra);
    if (res.status === 404) return fail("failed", status, extra);
    if (res.status === 429) {
      const wait = Math.min(retryAfterMs(res, now()), MAX_RETRY_AFTER_MS);
      if (wait >= opts.deadline - now()) return pending();
      await sleep(wait);
    }
    // 5xx and other transient answers: keep polling until the deadline.
  }
}
