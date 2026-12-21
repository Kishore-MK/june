/**
 * Run one Monid endpoint for a creator: through their Monid connection (June's MCP client calling
 * Monid's `monid_run`), or the legacy stored Monid key. Shared contract: the connections workstream
 * implements it; research and ideas code import only this.
 */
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

export async function runMonidFor(_creatorId: string, _req: MonidRequest): Promise<MonidResult> {
  return { ok: false, reason: "failed", message: "not implemented yet (connections workstream)" };
}
