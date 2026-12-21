/**
 * Run one Monid endpoint for a creator: through their Monid connection (June's MCP client calling
 * Monid's `monid_run`), or the legacy stored Monid key. Shared contract: the connections workstream
 * implements it; research and ideas code import only this.
 *
 * Same runners june_today uses: mcpRunner (./mcp-run) for the connection, runEndpoint (./run) for
 * the key. Output is untrusted provider data: callers read typed fields only.
 */
import { createHash } from "node:crypto";
import { loadCreator } from "@/auth";
import { isConnected } from "@/connect";
import { mcpRunner } from "./mcp-run";
import { type RunOutcome, runEndpoint } from "./run";
import { canonicalJson } from "./store";

export interface MonidRequest {
  /** Monid provider slug, e.g. "sft" for the free social endpoints. */
  provider: string;
  /** Endpoint path, e.g. "/free/youtube/search". */
  endpoint: string;
  /** The endpoint's body input. */
  input: Record<string, unknown>;
}

export type MonidResult =
  | { ok: true; output: unknown; costUsd: number }
  | { ok: false; reason: "not_connected" | "failed"; message: string };

/** Spend cap per run on the legacy key path (Monid refuses a run estimated above it). */
export const MAX_COST_USD = 0.01;
export const RUN_DEADLINE_MS = 60_000;

/** Test seam. Production uses the defaults. */
export interface ForCreatorDeps {
  connected?: (creatorId: string) => Promise<boolean>;
  apiKeyFor?: (creatorId: string) => Promise<string | null>;
  connectionRunner?: ReturnType<typeof mcpRunner>;
  keyRunner?: typeof runEndpoint;
  now?: () => number;
}

async function storedKey(creatorId: string): Promise<string | null> {
  try {
    return (await loadCreator(creatorId)).monidApiKey || null;
  } catch {
    return null;
  }
}

function toResult(o: RunOutcome): MonidResult {
  if (o.ok) return { ok: true, output: o.output, costUsd: o.costUsd };
  if (o.kind === "unauthorized") {
    return {
      ok: false,
      reason: "not_connected",
      message: "Monid isn't connected any more. Connect Monid in the June dashboard.",
    };
  }
  return { ok: false, reason: "failed", message: `Monid run did not complete (${o.kind}).` };
}

export async function runMonidFor(
  creatorId: string,
  req: MonidRequest,
  deps: ForCreatorDeps = {},
): Promise<MonidResult> {
  const now = deps.now ?? Date.now;
  const run = {
    provider: req.provider,
    endpoint: req.endpoint,
    input: { body: req.input },
    maxCost: MAX_COST_USD,
  };
  const digest = createHash("sha256")
    .update(canonicalJson([creatorId, run, Math.floor(now() / 600_000)]))
    .digest("hex");
  const opts = {
    apiKey: "",
    idempotencyKey: `june-${digest.slice(0, 48)}`,
    deadline: now() + RUN_DEADLINE_MS,
    now,
  };

  try {
    if (await (deps.connected ?? ((id) => isConnected(id, "monid")))(creatorId)) {
      return toResult(await (deps.connectionRunner ?? mcpRunner(creatorId))(run, opts));
    }
    const key = await (deps.apiKeyFor ?? storedKey)(creatorId);
    if (key) return toResult(await (deps.keyRunner ?? runEndpoint)(run, { ...opts, apiKey: key }));
  } catch {
    return { ok: false, reason: "failed", message: "Monid could not be reached right now." };
  }
  return {
    ok: false,
    reason: "not_connected",
    message: "Monid isn't connected. Connect Monid in the June dashboard.",
  };
}
