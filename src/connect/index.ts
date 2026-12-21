/**
 * June as an MCP client: the creator connects Monid and Higgsfield in the June dashboard (OAuth),
 * and June calls those servers' tools for them. Claude only ever adds June.
 *
 * Shared contract: other code imports only the names exported here. The OAuth flow lives in
 * ./oauth, the transport in ./call.
 */
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { db as defaultDb } from "@/db/client";
import type * as schema from "@/db/schema";
import { type ConnectProvider, connections } from "@/db/schema";
import { mcpToolCaller, type ToolCaller } from "./call";
import { deleteConnection, loadConnection, refreshConnection } from "./oauth";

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

/** Test seam: the db and the MCP transport. Production uses the defaults. */
export interface ConnectDeps {
  db?: PostgresJsDatabase<typeof schema>;
  caller?: ToolCaller;
  now?: () => number;
  fetch?: typeof fetch;
}

let overrides: ConnectDeps = {};
/** Tests only. */
export function setConnectDeps(d: ConnectDeps): void {
  overrides = d;
}
const getDb = () => overrides.db ?? defaultDb();

export async function listConnections(creatorId: string): Promise<Connection[]> {
  const rows = await getDb()
    .select({
      provider: connections.provider,
      accountLabel: connections.accountLabel,
      connectedAt: connections.createdAt,
    })
    .from(connections)
    .where(eq(connections.creatorId, creatorId));
  return rows;
}

export async function isConnected(creatorId: string, provider: ConnectProvider): Promise<boolean> {
  const [row] = await getDb()
    .select({ provider: connections.provider })
    .from(connections)
    .where(and(eq(connections.creatorId, creatorId), eq(connections.provider, provider)))
    .limit(1);
  return Boolean(row);
}

/** Refresh a minute before expiry. */
const EXPIRY_SKEW_MS = 60_000;

/** Calls one tool on the creator's connected MCP server, refreshing the token when needed. */
export async function callConnectedTool(
  creatorId: string,
  provider: ConnectProvider,
  tool: string,
  args: Record<string, unknown>,
): Promise<ConnectedToolResult> {
  const db = getDb();
  const now = overrides.now ?? Date.now;
  const caller = overrides.caller ?? mcpToolCaller;
  const deps = { db, now, fetch: overrides.fetch };

  const conn = await loadConnection(db, creatorId, provider);
  if (!conn) throw new NotConnectedError(provider);

  let token = conn.accessToken;
  if (conn.expiresAt && conn.expiresAt.getTime() - EXPIRY_SKEW_MS <= now()) {
    const fresh = await refreshConnection(creatorId, provider, conn, deps);
    if (!fresh) {
      await deleteConnection(db, creatorId, provider);
      throw new NotConnectedError(provider);
    }
    token = fresh;
  }

  const first = await caller(provider, token, tool, args);
  if (first !== "unauthorized") return first;

  const fresh = await refreshConnection(creatorId, provider, { ...conn, accessToken: token }, deps);
  if (!fresh) {
    await deleteConnection(db, creatorId, provider);
    throw new NotConnectedError(provider);
  }
  const second = await caller(provider, fresh, tool, args);
  if (second === "unauthorized") {
    await deleteConnection(db, creatorId, provider);
    throw new NotConnectedError(provider);
  }
  return second;
}
