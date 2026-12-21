/**
 * June as an MCP client: the creator connects Monid and Higgsfield in the June dashboard (OAuth),
 * and June calls those servers' tools for them. Claude only ever adds June.
 *
 * This file is the shared contract. The implementation (OAuth flow, token refresh, transport)
 * lands in the connections workstream; other code imports only these names.
 */
import type { ConnectProvider } from "@/db/schema";

export type { ConnectProvider };

/** Thrown when the creator has not connected the provider (or the sign-in expired for good). */
export class NotConnectedError extends Error {
  constructor(readonly provider: ConnectProvider) {
    super(`${provider} is not connected. Connect it in the June dashboard.`);
    this.name = "NotConnectedError";
  }
}

/** The parts of an MCP CallToolResult June reads. */
export interface ConnectedToolResult {
  content: Array<{ type: string; text?: string; [key: string]: unknown }>;
  structuredContent?: unknown;
  isError?: boolean;
}

export interface Connection {
  provider: ConnectProvider;
  accountLabel: string | null;
  connectedAt: Date;
}

/** Same-origin dashboard path that starts the sign-in for a provider. */
export function connectPath(provider: ConnectProvider): string {
  return `/connect/${provider}`;
}

export async function listConnections(_creatorId: string): Promise<Connection[]> {
  throw new Error("not implemented yet (connections workstream)");
}

export async function isConnected(
  _creatorId: string,
  _provider: ConnectProvider,
): Promise<boolean> {
  throw new Error("not implemented yet (connections workstream)");
}

/** Calls one tool on the creator's connected MCP server, refreshing the token when needed. */
export async function callConnectedTool(
  _creatorId: string,
  _provider: ConnectProvider,
  _tool: string,
  _args: Record<string, unknown>,
): Promise<ConnectedToolResult> {
  throw new Error("not implemented yet (connections workstream)");
}
