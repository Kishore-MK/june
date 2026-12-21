/**
 * June signs in to the creator's Monid and Higgsfield MCP servers (OAuth 2.1 + PKCE), from the
 * June dashboard. Uses the MCP client SDK's discovery and token helpers.
 *
 * Facts (fetched 2026-12-21):
 * - Monid: PRM https://mcp.monid.ai/.well-known/oauth-protected-resource → AS
 *   https://clerk.app.monid.ai, whose metadata has registration_endpoint, PKCE S256, auth methods
 *   none/basic/post, and no CIMD → dynamic client registration, stored in mcp_clients.
 * - Higgsfield: PRM https://mcp.higgsfield.ai/.well-known/oauth-protected-resource → AS
 *   https://higgsfield.ai/_clerk, with client_id_metadata_document_supported: true; DCR is switched
 *   off on 2027-01-01 (higgsfield.ai/blog/higgsfield-mcp-moves-to-cimd) → June's client id is the
 *   URL of its client metadata document (CIMD), falling back to DCR when unsupported.
 * Tokens and verifiers are stored AES-256-GCM encrypted (src/auth/crypto.ts) and never logged.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  type AuthorizationServerMetadata,
  discoverOAuthServerInfo,
  exchangeAuthorization,
  type FetchLike,
  type OAuthClientInformationMixed,
  type OAuthClientMetadata,
  type OAuthTokens,
  refreshAuthorization,
  registerClient,
  startAuthorization,
} from "@modelcontextprotocol/client";
import { and, eq, lt } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { baseUrl } from "@/auth/config";
import { decryptSecret, encryptSecret } from "@/auth/crypto";
import type * as schema from "@/db/schema";
import { type ConnectProvider, connections, connectStates, mcpClients } from "@/db/schema";

export const PROVIDERS: Record<
  ConnectProvider,
  { serverUrl: string; scope: string; name: string }
> = {
  monid: {
    serverUrl: "https://mcp.monid.ai/v1",
    // user:org:read makes Clerk's consent screen ask for a workspace and put it in the token's
    // org_id claim (clerk.com/docs/guides/configure/auth-strategies/oauth/how-clerk-implements-oauth).
    // Without it Monid's MCP answers every call with 401 "Re-authorize to select a workspace."
    // It is in the PRM's scopes_supported, which spec-following MCP clients request in full.
    scope: "openid profile email offline_access user:org:read",
    name: "Monid",
  },
  higgsfield: {
    serverUrl: "https://mcp.higgsfield.ai/mcp",
    scope: "openid email offline_access",
    name: "Higgsfield",
  },
};

type Db = PostgresJsDatabase<typeof schema>;

export const STATE_TTL_MS = 10 * 60 * 1000;
export const CLIENT_METADATA_PATH = "/oauth/june-mcp-client.json";

export interface OAuthDeps {
  db: Db;
  fetch?: FetchLike;
  now?: () => number;
  /** Defaults to JUNE_BASE_URL. */
  base?: string;
}

export function redirectUriFor(provider: ConnectProvider, base = baseUrl()): string {
  return `${base}/connect/${provider}/callback`;
}

export function clientMetadataUrl(base = baseUrl()): string {
  return `${base}${CLIENT_METADATA_PATH}`;
}

/** June's OAuth client metadata (served at CLIENT_METADATA_PATH for CIMD, sent for DCR). */
export function clientMetadata(base = baseUrl()): OAuthClientMetadata & { client_id: string } {
  return {
    client_id: clientMetadataUrl(base),
    client_name: "June",
    client_uri: base,
    redirect_uris: (Object.keys(PROVIDERS) as ConnectProvider[]).map((p) =>
      redirectUriFor(p, base),
    ),
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
}

interface ServerInfo {
  asUrl: string;
  metadata: AuthorizationServerMetadata | undefined;
  resource: string | undefined;
}

async function discover(provider: ConnectProvider, f?: FetchLike): Promise<ServerInfo> {
  const info = await discoverOAuthServerInfo(PROVIDERS[provider].serverUrl, { fetchFn: f });
  return {
    asUrl: info.authorizationServerUrl,
    metadata: info.authorizationServerMetadata,
    resource: info.resourceMetadata?.resource,
  };
}

/** CIMD when the server supports it, else a stored (or new) dynamic registration. */
async function clientInfo(
  provider: ConnectProvider,
  server: ServerInfo,
  d: OAuthDeps,
): Promise<OAuthClientInformationMixed> {
  const base = d.base ?? baseUrl();
  const meta = server.metadata as
    | (AuthorizationServerMetadata & Record<string, unknown>)
    | undefined;
  if (meta?.client_id_metadata_document_supported === true) {
    return { client_id: clientMetadataUrl(base) };
  }
  const redirectUri = redirectUriFor(provider, base);
  const [row] = await d.db
    .select()
    .from(mcpClients)
    .where(and(eq(mcpClients.provider, provider), eq(mcpClients.redirectUri, redirectUri)))
    .limit(1);
  if (row && coversScope(row.metadata.scope, PROVIDERS[provider].scope)) {
    return {
      client_id: row.clientId,
      ...(row.clientSecretEnc ? { client_secret: decryptSecret(row.clientSecretEnc) } : {}),
    };
  }
  const { client_id: _cimd, ...dcrMetadata } = clientMetadata(base);
  const registered = await registerClient(server.asUrl, {
    metadata: server.metadata,
    clientMetadata: { ...dcrMetadata, redirect_uris: [redirectUri] },
    scope: PROVIDERS[provider].scope,
    fetchFn: d.fetch,
  });
  const { client_secret, ...rest } = registered;
  await d.db
    .insert(mcpClients)
    .values({
      provider,
      redirectUri,
      clientId: registered.client_id,
      clientSecretEnc: client_secret ? encryptSecret(client_secret) : null,
      metadata: rest as Record<string, unknown>,
    })
    .onConflictDoUpdate({
      target: [mcpClients.provider, mcpClients.redirectUri],
      set: {
        clientId: registered.client_id,
        clientSecretEnc: client_secret ? encryptSecret(client_secret) : null,
        metadata: rest as Record<string, unknown>,
      },
    });
  return { client_id: registered.client_id, ...(client_secret ? { client_secret } : {}) };
}

/**
 * True when a stored registration may ask for every scope June requests. A registration without a
 * scope field places no limit; one made before June asked for a new scope is replaced.
 */
function coversScope(registered: unknown, wanted: string): boolean {
  if (typeof registered !== "string") return true;
  const have = new Set(registered.split(" "));
  return wanted.split(" ").every((s) => have.has(s));
}

function hashState(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}

/** Same-origin path only (no scheme, no //host); anything else becomes /dashboard. */
export function safeReturnTo(v: string | null | undefined): string {
  if (!v?.startsWith("/") || v.startsWith("//") || v.includes("\\")) return "/dashboard";
  return v.slice(0, 300);
}

/** Starts the sign-in: returns the provider's authorization URL to redirect the creator to. */
export async function startConnect(
  creatorId: string,
  provider: ConnectProvider,
  returnTo: string,
  d: OAuthDeps,
): Promise<URL> {
  const now = d.now ?? Date.now;
  const base = d.base ?? baseUrl();
  const server = await discover(provider, d.fetch);
  const client = await clientInfo(provider, server, d);
  const state = randomBytes(24).toString("base64url");
  const redirectUri = redirectUriFor(provider, base);
  const { authorizationUrl, codeVerifier } = await startAuthorization(server.asUrl, {
    metadata: server.metadata,
    clientInformation: client,
    redirectUrl: redirectUri,
    scope: PROVIDERS[provider].scope,
    state,
    resource: server.resource,
  });
  await d.db.delete(connectStates).where(lt(connectStates.expiresAt, new Date(now())));
  await d.db.insert(connectStates).values({
    stateHash: hashState(state),
    creatorId,
    provider,
    codeVerifierEnc: encryptSecret(codeVerifier),
    redirectUri,
    returnTo: safeReturnTo(returnTo),
    expiresAt: new Date(now() + STATE_TTL_MS),
  });
  return authorizationUrl;
}

/** A display label from the id_token's email or name. The token is not verified: label only. */
export function labelFromIdToken(idToken: unknown): string | null {
  if (typeof idToken !== "string") return null;
  const payload = idToken.split(".")[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<
      string,
      unknown
    >;
    const v = claims.email ?? claims.name ?? claims.preferred_username;
    return typeof v === "string" ? v.slice(0, 120) : null;
  } catch {
    return null;
  }
}

async function saveTokens(
  d: OAuthDeps,
  creatorId: string,
  provider: ConnectProvider,
  tokens: OAuthTokens,
  label: string | null | undefined,
  previousRefresh?: string | null,
): Promise<void> {
  const now = (d.now ?? Date.now)();
  const refresh = tokens.refresh_token ?? previousRefresh ?? null;
  const row = {
    accessTokenEnc: encryptSecret(tokens.access_token),
    refreshTokenEnc: refresh ? encryptSecret(refresh) : null,
    expiresAt: tokens.expires_in ? new Date(now + tokens.expires_in * 1000) : null,
    scope: tokens.scope ?? null,
    updatedAt: new Date(now),
  };
  await d.db
    .insert(connections)
    .values({ creatorId, provider, ...row, accountLabel: label ?? null })
    .onConflictDoUpdate({
      target: [connections.creatorId, connections.provider],
      set: label === undefined ? row : { ...row, accountLabel: label },
    });
}

export type FinishResult =
  | { ok: true; creatorId: string; provider: ConnectProvider; returnTo: string }
  | { ok: false; provider: ConnectProvider; reason: string };

/** Finishes the sign-in from the callback's `code` and `state`, and stores the connection. */
export async function finishConnect(
  provider: ConnectProvider,
  params: { code: string | null; state: string | null; iss?: string | null; error?: string | null },
  d: OAuthDeps,
): Promise<FinishResult> {
  const now = d.now ?? Date.now;
  if (!params.state) return { ok: false, provider, reason: "missing_state" };
  const [pending] = await d.db
    .delete(connectStates)
    .where(eq(connectStates.stateHash, hashState(params.state)))
    .returning();
  if (!pending || pending.provider !== provider || pending.expiresAt.getTime() < now()) {
    return { ok: false, provider, reason: "bad_state" };
  }
  if (params.error || !params.code) return { ok: false, provider, reason: "denied" };
  const server = await discover(provider, d.fetch);
  const client = await clientInfo(provider, server, d);
  const tokens = await exchangeAuthorization(server.asUrl, {
    metadata: server.metadata,
    clientInformation: client,
    authorizationCode: params.code,
    ...(params.iss ? { iss: params.iss } : {}),
    codeVerifier: decryptSecret(pending.codeVerifierEnc),
    redirectUri: pending.redirectUri,
    resource: server.resource,
    fetchFn: d.fetch,
  });
  await saveTokens(d, pending.creatorId, provider, tokens, labelFromIdToken(tokens.id_token));
  return { ok: true, creatorId: pending.creatorId, provider, returnTo: pending.returnTo };
}

export interface StoredConnection {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
}

export async function loadConnection(
  db: Db,
  creatorId: string,
  provider: ConnectProvider,
): Promise<StoredConnection | null> {
  const [row] = await db
    .select()
    .from(connections)
    .where(and(eq(connections.creatorId, creatorId), eq(connections.provider, provider)))
    .limit(1);
  if (!row) return null;
  try {
    return {
      accessToken: decryptSecret(row.accessTokenEnc),
      refreshToken: row.refreshTokenEnc ? decryptSecret(row.refreshTokenEnc) : null,
      expiresAt: row.expiresAt,
    };
  } catch {
    return null;
  }
}

export async function deleteConnection(
  db: Db,
  creatorId: string,
  provider: ConnectProvider,
): Promise<void> {
  await db
    .delete(connections)
    .where(and(eq(connections.creatorId, creatorId), eq(connections.provider, provider)));
}

/** Uses the refresh token; returns the new access token, or null when refreshing is impossible. */
export async function refreshConnection(
  creatorId: string,
  provider: ConnectProvider,
  current: StoredConnection,
  d: OAuthDeps,
): Promise<string | null> {
  if (!current.refreshToken) return null;
  try {
    const server = await discover(provider, d.fetch);
    const client = await clientInfo(provider, server, d);
    const tokens = await refreshAuthorization(server.asUrl, {
      metadata: server.metadata,
      clientInformation: client,
      refreshToken: current.refreshToken,
      resource: server.resource,
      fetchFn: d.fetch,
    });
    await saveTokens(d, creatorId, provider, tokens, undefined, current.refreshToken);
    return tokens.access_token;
  } catch {
    return null;
  }
}
