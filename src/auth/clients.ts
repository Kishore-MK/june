/**
 * OAuth clients: Dynamic Client Registration (RFC 7591) and Client ID Metadata Documents
 * (draft-ietf-oauth-client-id-metadata-document-00, MCP 2026-07-28 "Client Registration").
 * All clients are public (token_endpoint_auth_method "none") and must use PKCE S256.
 */
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db/client";

export type ClientKind = "dcr" | "cimd";

export interface OAuthClient {
  clientId: string;
  kind: ClientKind;
  clientName: string | null;
  redirectUris: string[];
}

/** A client problem we can explain to the person on the /authorize page (no redirect). */
export class ClientError extends Error {}

// ---------- Redirect URIs ----------

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isLoopbackHttp(u: URL): boolean {
  return u.protocol === "http:" && LOOPBACK_HOSTS.has(u.hostname);
}

/**
 * MCP 2026-07-28 security considerations: "All redirect URIs MUST be either localhost or use
 * HTTPS." No fragments (RFC 6749 §3.1.2) and no credentials in the URI.
 */
export function isAllowedRedirectUri(value: string): boolean {
  const u = parseUrl(value);
  if (!u || u.hash || value.includes("#") || u.username || u.password) return false;
  return u.protocol === "https:" || isLoopbackHttp(u);
}

/**
 * Exact string match against the registered redirect URIs. The one exception is a loopback
 * http redirect, where the port is ignored (RFC 8252 §7.3). Claude Code relies on this: it
 * registers http://localhost/callback and http://127.0.0.1/callback and then uses an ephemeral
 * port (claude.com/docs/connectors/building/authentication#callback-urls).
 */
export function redirectUriMatches(registered: readonly string[], requested: string): boolean {
  if (registered.includes(requested)) return true;
  const req = parseUrl(requested);
  if (!req || !isLoopbackHttp(req) || req.hash || req.username || req.password) return false;
  return registered.some((r) => {
    const u = parseUrl(r);
    return (
      !!u &&
      isLoopbackHttp(u) &&
      u.hostname === req.hostname &&
      u.pathname === req.pathname &&
      u.search === req.search
    );
  });
}

// ---------- Dynamic Client Registration ----------

const RegistrationRequest = z.object({
  redirect_uris: z.array(z.string().max(2048)).min(1).max(10),
  client_name: z.string().trim().max(200).optional(),
  client_uri: z.string().max(2048).optional(),
  logo_uri: z.string().max(2048).optional(),
  scope: z.string().max(1000).optional(),
  grant_types: z.array(z.string().max(100)).max(10).optional(),
  response_types: z.array(z.string().max(100)).max(10).optional(),
  token_endpoint_auth_method: z.string().max(100).optional(),
  application_type: z.string().max(50).optional(),
  software_id: z.string().max(200).optional(),
  software_version: z.string().max(200).optional(),
});

export type RegistrationResult =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; error: "invalid_redirect_uri" | "invalid_client_metadata"; description: string };

const SUPPORTED_GRANTS = ["authorization_code", "refresh_token"];

/** Validates an RFC 7591 registration request, stores the client and returns the 201 body. */
export async function registerClient(input: unknown): Promise<RegistrationResult> {
  const parsed = RegistrationRequest.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path.join(".") || "body";
    const error = field.startsWith("redirect_uris")
      ? "invalid_redirect_uri"
      : "invalid_client_metadata";
    return { ok: false, error, description: `Invalid or missing field: ${field}` };
  }
  const req = parsed.data;
  const bad = req.redirect_uris.find((u) => !isAllowedRedirectUri(u));
  if (bad !== undefined) {
    return {
      ok: false,
      error: "invalid_redirect_uri",
      description:
        "Each redirect_uri must be an https URL or an http loopback URL, without a fragment",
    };
  }
  const grantTypes = req.grant_types
    ? req.grant_types.filter((g) => SUPPORTED_GRANTS.includes(g))
    : SUPPORTED_GRANTS;
  if (!grantTypes.includes("authorization_code")) {
    return {
      ok: false,
      error: "invalid_client_metadata",
      description: "grant_types must include authorization_code (refresh_token is also supported)",
    };
  }
  if (req.response_types && !req.response_types.includes("code")) {
    return {
      ok: false,
      error: "invalid_client_metadata",
      description: 'response_types must include "code"',
    };
  }

  const clientId = `dcr_${crypto.randomUUID()}`;
  // Public clients only: whatever auth method was asked for, the client is registered as "none"
  // (RFC 7591 §3.2.1 lets the server replace requested values; the client uses what we return).
  const stored = {
    client_name: req.client_name,
    client_uri: req.client_uri,
    logo_uri: req.logo_uri,
    scope: req.scope,
    grant_types: grantTypes,
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    application_type: req.application_type,
    software_id: req.software_id,
    software_version: req.software_version,
  };
  const metadata = Object.fromEntries(Object.entries(stored).filter(([, v]) => v !== undefined));
  const issuedAt = Math.floor(Date.now() / 1000);
  await db()
    .insert(schema.oauthClients)
    .values({
      clientId,
      kind: "dcr",
      clientName: req.client_name ?? null,
      redirectUris: req.redirect_uris,
      metadata,
    });
  return {
    ok: true,
    body: {
      client_id: clientId,
      client_id_issued_at: issuedAt,
      redirect_uris: req.redirect_uris,
      ...metadata,
    },
  };
}

// ---------- Client ID Metadata Documents ----------

export const CIMD_TIMEOUT_MS = 5_000;
export const CIMD_MAX_BYTES = 64 * 1024;
const CIMD_MIN_CACHE_S = 5 * 60;
const CIMD_MAX_CACHE_S = 24 * 60 * 60;
const CIMD_DEFAULT_CACHE_S = 60 * 60;

const CimdDocument = z.object({
  client_id: z.string(),
  client_name: z.string().max(200).optional(),
  redirect_uris: z.array(z.string().max(2048)).min(1).max(20),
  token_endpoint_auth_method: z.string().optional(),
});

/** Draft CIMD §3: https, a path, no fragment, no credentials, no dot segments. */
export function isCimdClientId(clientId: string): boolean {
  if (!clientId.startsWith("https://")) return false;
  const u = parseUrl(clientId);
  if (u?.protocol !== "https:" || u.hash || clientId.includes("#")) return false;
  if (u.username || u.password) return false;
  if (u.pathname === "/" || u.pathname === "") return false;
  const rawPath = clientId.slice(clientId.indexOf("/", "https://".length));
  return !rawPath.split(/[/?]/).some((seg) => seg === "." || seg === "..");
}

// SSRF guard (MCP security considerations, CIMD draft §6): never fetch internal addresses.
const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(net, prefix, "ipv4");
}
// IPv4-mapped IPv6 (::ffff:a.b.c.d) needs no rule of its own: BlockList checks it against the
// IPv4 rules above (verified on Node 22), and a ::ffff:0:0/96 rule would block every IPv4 address.
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["100::", 64],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  blocked.addSubnet(net, prefix, "ipv6");
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  if (family === 6) return !blocked.check(address, "ipv6");
  return false;
}

async function assertPublicHost(hostname: string): Promise<void> {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost")) {
    throw new ClientError("client_id points at a private address");
  }
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (addresses.length === 0 || !addresses.every(isPublicAddress)) {
    throw new ClientError("client_id points at a private address");
  }
}

function cacheSeconds(cacheControl: string | null): number {
  const match = cacheControl?.match(/max-age=(\d+)/i);
  const maxAge = match ? Number(match[1]) : CIMD_DEFAULT_CACHE_S;
  return Math.min(CIMD_MAX_CACHE_S, Math.max(CIMD_MIN_CACHE_S, maxAge));
}

async function readCapped(res: Response, maxBytes: number): Promise<string> {
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new ClientError("client metadata document is too large");
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new ClientError("client metadata document is too large");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Fetches and validates a Client ID Metadata Document: https only, public addresses only, no
 * redirects, 5 s overall timeout, 64 KB cap, client_id in the document equal to the URL.
 */
export async function fetchClientMetadata(
  clientId: string,
  opts: { timeoutMs?: number } = {},
): Promise<{ client: OAuthClient; document: Record<string, unknown>; cacheS: number }> {
  if (!isCimdClientId(clientId)) throw new ClientError("client_id is not a valid metadata URL");
  const url = new URL(clientId);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? CIMD_TIMEOUT_MS);
  try {
    const timeout = new Promise<never>((_, reject) => {
      controller.signal.addEventListener("abort", () =>
        reject(new ClientError("client metadata document timed out")),
      );
    });
    const work = (async () => {
      await assertPublicHost(url.hostname);
      const res = await fetch(url, {
        redirect: "error",
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      if (res.status !== 200) {
        throw new ClientError(`client metadata document answered HTTP ${res.status}`);
      }
      const text = await readCapped(res, CIMD_MAX_BYTES);
      return { text, cacheControl: res.headers.get("cache-control") };
    })();
    const { text, cacheControl } = await Promise.race([work, timeout]);
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new ClientError("client metadata document is not valid JSON");
    }
    const doc = CimdDocument.safeParse(raw);
    if (!doc.success) {
      throw new ClientError("client metadata document is missing client_id or redirect_uris");
    }
    if (doc.data.client_id !== clientId) {
      throw new ClientError("client_id in the metadata document does not match its URL");
    }
    const method = doc.data.token_endpoint_auth_method;
    if (method !== undefined && method !== "none") {
      throw new ClientError(`token_endpoint_auth_method "${method}" is not supported (use "none")`);
    }
    return {
      client: {
        clientId,
        kind: "cimd",
        clientName: doc.data.client_name ?? null,
        redirectUris: doc.data.redirect_uris,
      },
      document: raw as Record<string, unknown>,
      cacheS: cacheSeconds(cacheControl),
    };
  } catch (err) {
    if (err instanceof ClientError) throw err;
    throw new ClientError("could not fetch the client metadata document");
  } finally {
    clearTimeout(timer);
  }
}

type ClientRow = typeof schema.oauthClients.$inferSelect;

function fromRow(row: ClientRow): OAuthClient {
  return {
    clientId: row.clientId,
    kind: row.kind,
    clientName: row.clientName,
    redirectUris: row.redirectUris,
  };
}

/**
 * Finds a client by id. DCR ids come from oauth_clients. https ids are CIMD: served from the
 * oauth_clients cache while fresh, otherwise fetched again (a stale copy is used only if the
 * fetch fails). Returns null for an unknown DCR id; throws ClientError for a bad CIMD document.
 */
export async function resolveClient(clientId: string): Promise<OAuthClient | null> {
  if (!clientId || clientId.length > 2048) return null;
  const [row] = await db()
    .select()
    .from(schema.oauthClients)
    .where(eq(schema.oauthClients.clientId, clientId))
    .limit(1);

  if (!clientId.startsWith("https://")) {
    return row && row.kind === "dcr" ? fromRow(row) : null;
  }

  const cachedUntil = Date.parse(String(row?.metadata.cachedUntil ?? ""));
  if (row && row.kind === "cimd" && cachedUntil > Date.now()) return fromRow(row);

  try {
    const { client, document, cacheS } = await fetchClientMetadata(clientId);
    const values = {
      kind: "cimd" as const,
      clientName: client.clientName,
      redirectUris: client.redirectUris,
      metadata: { document, cachedUntil: new Date(Date.now() + cacheS * 1000).toISOString() },
    };
    await db()
      .insert(schema.oauthClients)
      .values({ clientId, ...values })
      .onConflictDoUpdate({ target: schema.oauthClients.clientId, set: values });
    return client;
  } catch (err) {
    if (row && row.kind === "cimd") return fromRow(row);
    throw err;
  }
}
