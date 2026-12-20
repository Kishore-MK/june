/**
 * Authorization codes and opaque tokens. Only sha256 hashes are stored (oauth_codes,
 * oauth_tokens). Codes are single use and last 10 minutes; access tokens 1 hour; refresh tokens
 * 30 days and rotate on every use (OAuth 2.1 §4.3.1, required for public clients by MCP).
 */
import { and, eq, gte, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db/client";
import {
  ACCESS_TOKEN_TTL_S,
  CODE_TTL_S,
  isOurResource,
  REFRESH_REUSE_GRACE_S,
  REFRESH_TOKEN_TTL_S,
} from "./config";
import { pkceChallenge, randomToken, safeEqual, sha256Hex } from "./crypto";

export interface TokenSet {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope?: string;
}

/** An RFC 6749 §5.2 error the token endpoint returns as-is. */
export class GrantError extends Error {
  constructor(
    readonly code: "invalid_request" | "invalid_grant" | "invalid_client" | "invalid_target",
    description: string,
  ) {
    super(description);
  }
}

const VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/; // RFC 7636 §4.1
export const CHALLENGE = /^[A-Za-z0-9_-]{43}$/; // base64url(sha256) is always 43 chars

const secondsFromNow = (s: number) => new Date(Date.now() + s * 1000);

export async function issueCode(input: {
  clientId: string;
  creatorId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: string | null;
  resource: string | null;
}): Promise<string> {
  const code = `jac_${randomToken()}`;
  await db()
    .insert(schema.oauthCodes)
    .values({ codeHash: sha256Hex(code), ...input, expiresAt: secondsFromNow(CODE_TTL_S) });
  return code;
}

async function issueTokens(clientId: string, creatorId: string, scope: string | null) {
  const access = `jat_${randomToken()}`;
  const refresh = `jrt_${randomToken()}`;
  await db()
    .insert(schema.oauthTokens)
    .values([
      {
        tokenHash: sha256Hex(access),
        kind: "access",
        clientId,
        creatorId,
        scope,
        expiresAt: secondsFromNow(ACCESS_TOKEN_TTL_S),
      },
      {
        tokenHash: sha256Hex(refresh),
        kind: "refresh",
        clientId,
        creatorId,
        scope,
        expiresAt: secondsFromNow(REFRESH_TOKEN_TTL_S),
      },
    ]);
  const set: TokenSet = {
    access_token: access,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL_S,
    refresh_token: refresh,
  };
  if (scope) set.scope = scope;
  return set;
}

/** Revokes every live token of one creator for one client (optionally only those issued since). */
async function revokeFamily(clientId: string, creatorId: string, since?: Date) {
  const t = schema.oauthTokens;
  const conds = [eq(t.clientId, clientId), eq(t.creatorId, creatorId), isNull(t.revokedAt)];
  if (since) conds.push(gte(t.createdAt, since));
  await db()
    .update(t)
    .set({ revokedAt: new Date() })
    .where(and(...conds));
}

/** grant_type=authorization_code with PKCE (RFC 6749 §4.1.3, RFC 7636 §4.6, RFC 8707 §2.2). */
export async function exchangeCode(p: URLSearchParams): Promise<TokenSet> {
  const code = p.get("code");
  const clientId = p.get("client_id");
  const redirectUri = p.get("redirect_uri");
  const verifier = p.get("code_verifier");
  const resource = p.get("resource");
  if (!code) throw new GrantError("invalid_request", "code is required");
  if (!clientId) throw new GrantError("invalid_request", "client_id is required");
  if (!redirectUri) throw new GrantError("invalid_request", "redirect_uri is required");
  if (!verifier || !VERIFIER.test(verifier)) {
    throw new GrantError("invalid_request", "code_verifier is required (43-128 characters)");
  }

  const c = schema.oauthCodes;
  const codeHash = sha256Hex(code);
  // Mark the code used atomically first, so two concurrent exchanges can never both win.
  const [row] = await db()
    .update(c)
    .set({ usedAt: new Date() })
    .where(and(eq(c.codeHash, codeHash), isNull(c.usedAt)))
    .returning();
  if (!row) {
    const [used] = await db().select().from(c).where(eq(c.codeHash, codeHash)).limit(1);
    if (used) {
      // OAuth 2.1 §4.1.3: a reused code should revoke the tokens issued from it.
      await revokeFamily(used.clientId, used.creatorId, used.createdAt);
    }
    throw new GrantError("invalid_grant", "The authorization code is invalid or was already used");
  }
  if (row.expiresAt.getTime() <= Date.now()) {
    throw new GrantError("invalid_grant", "The authorization code expired; sign in again");
  }
  if (row.clientId !== clientId) {
    throw new GrantError("invalid_grant", "The code was issued to a different client");
  }
  if (row.redirectUri !== redirectUri) {
    throw new GrantError("invalid_grant", "redirect_uri does not match the authorization request");
  }
  if (!safeEqual(pkceChallenge(verifier), row.codeChallenge)) {
    throw new GrantError("invalid_grant", "code_verifier does not match the code_challenge");
  }
  if (resource !== null) {
    const sameAsAuthorize = row.resource === null || row.resource === resource;
    if (!isOurResource(resource) || !sameAsAuthorize) {
      throw new GrantError("invalid_target", "resource must be this server's MCP URL");
    }
  }
  return issueTokens(row.clientId, row.creatorId, row.scope);
}

/** grant_type=refresh_token. The presented refresh token is revoked and a new pair issued. */
export async function refreshTokens(p: URLSearchParams): Promise<TokenSet> {
  const token = p.get("refresh_token");
  const clientId = p.get("client_id");
  const resource = p.get("resource");
  if (!token) throw new GrantError("invalid_request", "refresh_token is required");
  if (resource !== null && !isOurResource(resource)) {
    throw new GrantError("invalid_target", "resource must be this server's MCP URL");
  }

  const t = schema.oauthTokens;
  const tokenHash = sha256Hex(token);
  const live = [
    eq(t.tokenHash, tokenHash),
    eq(t.kind, "refresh"),
    isNull(t.revokedAt),
    sql`${t.expiresAt} > now()`,
  ];
  // A client that names itself can only rotate its own tokens (and cannot burn anyone else's).
  if (clientId !== null) live.push(eq(t.clientId, clientId));
  // Revoke atomically first, so two concurrent refreshes can never both win.
  const [row] = await db()
    .update(t)
    .set({ revokedAt: new Date() })
    .where(and(...live))
    .returning();
  if (!row) {
    const [old] = await db()
      .select()
      .from(t)
      .where(and(eq(t.tokenHash, tokenHash), eq(t.kind, "refresh")))
      .limit(1);
    if (old && clientId !== null && old.clientId !== clientId) {
      throw new GrantError("invalid_grant", "The refresh token was issued to a different client");
    }
    const rotatedAgo = old?.revokedAt ? (Date.now() - old.revokedAt.getTime()) / 1000 : 0;
    if (old?.revokedAt && rotatedAgo > REFRESH_REUSE_GRACE_S) {
      // Replay of a rotated refresh token: assume theft and end that client's session
      // (OAuth 2.0 Security BCP §4.14.2). Within the grace window it is likely a client race.
      await revokeFamily(old.clientId, old.creatorId);
    }
    throw new GrantError("invalid_grant", "The refresh token is invalid, expired or already used");
  }
  return issueTokens(row.clientId, row.creatorId, row.scope);
}

export interface VerifiedAccess {
  creatorId: string;
  clientId: string;
  scopes: string[];
  /** Seconds since epoch. */
  expiresAt: number;
}

export type AccessCheck =
  { ok: true; access: VerifiedAccess } | { ok: false; reason: "unknown" | "expired" | "revoked" };

/** Looks up an opaque access token by its hash. */
export async function verifyAccessToken(token: string): Promise<AccessCheck> {
  const t = schema.oauthTokens;
  const [row] = await db()
    .select()
    .from(t)
    .where(and(eq(t.tokenHash, sha256Hex(token)), eq(t.kind, "access")))
    .limit(1);
  if (!row) return { ok: false, reason: "unknown" };
  if (row.revokedAt) return { ok: false, reason: "revoked" };
  if (row.expiresAt.getTime() <= Date.now()) return { ok: false, reason: "expired" };
  return {
    ok: true,
    access: {
      creatorId: row.creatorId,
      clientId: row.clientId,
      scopes: row.scope ? row.scope.split(" ").filter(Boolean) : [],
      expiresAt: Math.floor(row.expiresAt.getTime() / 1000),
    },
  };
}
