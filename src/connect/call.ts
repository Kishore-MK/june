/**
 * One MCP tool call on a connected server: SDK Client + Streamable HTTP transport with the
 * creator's bearer token, 30 s per call. A 401 comes back as "unauthorized" so the caller can
 * refresh and retry. Tool output is untrusted data; it is returned, never interpreted here.
 */
import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import type { ConnectProvider } from "@/db/schema";
import type { ConnectedToolResult } from "./index";
import { PROVIDERS } from "./oauth";

export const CALL_TIMEOUT_MS = 30_000;

export type ToolCaller = (
  provider: ConnectProvider,
  accessToken: string,
  tool: string,
  args: Record<string, unknown>,
) => Promise<ConnectedToolResult | "unauthorized">;

function isUnauthorized(e: unknown): boolean {
  if (e instanceof UnauthorizedError) return true;
  const msg = e instanceof Error ? e.message : "";
  return /\b401\b|unauthori[sz]ed|invalid_token/i.test(msg);
}

export const mcpToolCaller: ToolCaller = async (provider, accessToken, tool, args) => {
  const transport = new StreamableHTTPClientTransport(new URL(PROVIDERS[provider].serverUrl), {
    requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
  const client = new Client({ name: "june", version: "1.0.0" });
  try {
    await client.connect(transport, { timeout: CALL_TIMEOUT_MS });
    const result = await client.callTool(
      { name: tool, arguments: args },
      { timeout: CALL_TIMEOUT_MS },
    );
    return result as ConnectedToolResult;
  } catch (e) {
    if (isUnauthorized(e)) return "unauthorized";
    throw new Error(`${PROVIDERS[provider].name} call failed`);
  } finally {
    await client.close().catch(() => {});
  }
};
