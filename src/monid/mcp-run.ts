/**
 * Runs a Monid endpoint through the creator's Monid connection (June's MCP client, src/connect)
 * instead of the REST API and a key. Same RunOutcome as run.ts, so caching, the ledger, fallbacks
 * and the adapters work unchanged.
 *
 * Monid MCP facts (github.com/monid-ai/plugins, plugins/monid/skills/monid/SKILL.md):
 * `monid_run` takes { provider, endpoint, input: { body?, queryParams?, pathParams? } } and
 * "returns immediately with a run ID (or a terminal status)"; "If status is RUNNING, poll
 * monid_get_run every 5–10 seconds until terminal". Terminal: COMPLETED, FAILED, BLOCKED, STOPPED,
 * TIMED_OUT. The tool result is read from structuredContent, else from JSON in the text block.
 * Tool output is untrusted data: only typed fields are read, never followed.
 */
import { type ConnectedToolResult, callConnectedTool, NotConnectedError } from "@/connect";
import { isRecord } from "./normalize";
import {
  costOf,
  type RunErrorKind,
  type RunOptions,
  type RunOutcome,
  type RunRequest,
} from "./run";

export type CallTool = (
  creatorId: string,
  provider: "monid",
  tool: string,
  args: Record<string, unknown>,
) => Promise<ConnectedToolResult>;

export const POLL_MS = 5_000;

/** The run object in a Monid tool result: structuredContent, else the first JSON text block. */
export function runBody(result: ConnectedToolResult): Record<string, unknown> | null {
  if (isRecord(result.structuredContent)) {
    const sc = result.structuredContent;
    return isRecord(sc.run) ? sc.run : sc;
  }
  for (const block of result.content ?? []) {
    if (block.type !== "text" || typeof block.text !== "string") continue;
    try {
      const v: unknown = JSON.parse(block.text);
      if (isRecord(v)) return isRecord(v.run) ? v.run : v;
    } catch {
      // not JSON: try the next block
    }
  }
  return null;
}

function failed(kind: RunErrorKind, status: string, runId: string | null, costUsd = 0): RunOutcome {
  return { ok: false, kind, status, runId, costUsd, httpStatus: null, errorCode: null };
}

function outcomeOf(body: Record<string, unknown>): RunOutcome | "pending" {
  const status = typeof body.status === "string" ? body.status.toUpperCase() : "";
  const runId =
    typeof body.runId === "string" ? body.runId : typeof body.id === "string" ? body.id : null;
  const cost = costOf(body);
  switch (status) {
    case "COMPLETED": {
      const provider = isRecord(body.providerResponse) ? body.providerResponse.httpStatus : 200;
      const providerStatus = typeof provider === "number" ? provider : 200;
      if (providerStatus === 404) return failed("not_found", status, runId, cost);
      if (providerStatus >= 400) return failed("provider_error", status, runId, cost);
      return {
        ok: true,
        status: "COMPLETED",
        runId: runId ?? "mcp",
        output: body.output ?? null,
        costUsd: cost,
        providerStatus,
      };
    }
    case "BLOCKED":
      return failed("blocked", status, runId, cost);
    case "TIMED_OUT":
      return failed("timed_out", status, runId, cost);
    case "FAILED":
    case "STOPPED":
      return failed("failed", status, runId, cost);
    case "READY":
    case "RUNNING":
    case "STOPPING":
    case "PENDING":
      return "pending";
    default:
      return failed("failed", status || "UNKNOWN", runId, cost);
  }
}

/** A runner for createMonidClient's `deps.runner` that goes through the Monid connection. */
export function mcpRunner(creatorId: string, call: CallTool = callConnectedTool) {
  return async (req: RunRequest, opts: RunOptions): Promise<RunOutcome> => {
    const now = opts.now ?? Date.now;
    const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    try {
      const first = await call(creatorId, "monid", "monid_run", {
        provider: req.provider,
        endpoint: req.endpoint,
        input: req.input,
      });
      let body = runBody(first);
      if (first.isError || !body) return failed("bad_request", "TOOL_ERROR", null);
      let out = outcomeOf(body);
      const runId = typeof body.runId === "string" ? body.runId : null;
      while (out === "pending") {
        if (!runId || opts.deadline - now() < POLL_MS) return failed("pending", "RUNNING", runId);
        await sleep(POLL_MS);
        const next = await call(creatorId, "monid", "monid_get_run", { runId });
        body = runBody(next);
        if (next.isError || !body) return failed("failed", "TOOL_ERROR", runId);
        out = outcomeOf(body);
      }
      return out;
    } catch (e) {
      if (e instanceof NotConnectedError) return failed("unauthorized", "NOT_CONNECTED", null);
      return failed("network", "MCP_ERROR", null);
    }
  };
}
