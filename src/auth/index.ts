/**
 * Auth workstream (feat/auth-oauth) owns this folder. See plans/05-auth-and-security.md.
 * Contract used by app/mcp/route.ts and by the tools glue:
 * - withJuneAuth(handler): bearer verification for /mcp
 * - creatorIdFrom(ctx.http?.authInfo): the signed-in creator's id inside a tool handler
 * - loadCreator(creatorId): handles plus the decrypted Monid key (never log it)
 */
import type { AuthInfo } from "@modelcontextprotocol/server";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { withMcpAuth } from "mcp-handler";
import { env } from "@/env";
import { baseUrl, resourceUrl } from "./config";
import { isUuid } from "./creators";
import { verifyAccessToken } from "./tokens";

export type { LoadedCreator } from "./creators";
export { loadCreator } from "./creators";

export type JuneAuth = { creatorId: string };

type Handler = (req: Request) => Promise<Response>;

export interface JuneAuthOptions {
  /** Overrides JUNE_DEV_AUTH (tests only). */
  devAuth?: boolean;
}

export const DEV_CREATOR_HEADER = "x-june-dev-creator";

async function verify(req: Request, token: string | undefined, devAuth: boolean) {
  if (devAuth) {
    const devCreator = req.headers.get(DEV_CREATOR_HEADER);
    if (devCreator !== null) {
      if (!isUuid(devCreator)) {
        throw new OAuthError(OAuthErrorCode.InvalidToken, `${DEV_CREATOR_HEADER} must be a uuid`);
      }
      const info: AuthInfo = {
        token: "dev",
        clientId: "dev",
        scopes: [],
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        resource: new URL(resourceUrl()),
        extra: { creatorId: devCreator.toLowerCase() },
      };
      return info;
    }
  }
  if (!token) return undefined; // withMcpAuth answers 401 "No authorization provided"

  let check: Awaited<ReturnType<typeof verifyAccessToken>>;
  try {
    check = await verifyAccessToken(token);
  } catch {
    // A database hiccup is not the client's fault: answer 500, not 401 (which would force re-auth).
    throw new OAuthError(OAuthErrorCode.ServerError, "Could not check the access token; try again");
  }
  if (!check.ok) {
    const why =
      check.reason === "expired" ? "The access token expired" : "The access token is not valid";
    throw new OAuthError(OAuthErrorCode.InvalidToken, why);
  }
  const info: AuthInfo = {
    token,
    clientId: check.access.clientId,
    scopes: check.access.scopes,
    expiresAt: check.access.expiresAt,
    // Every token we issue is for this resource: /authorize and /oauth/token refuse any other.
    resource: new URL(resourceUrl()),
    extra: { creatorId: check.access.creatorId },
  };
  return info;
}

/**
 * Wraps the MCP handler. Verifies the bearer token (opaque, sha256-hashed in oauth_tokens) and
 * answers 401 with an RFC 9728 `WWW-Authenticate: Bearer resource_metadata="…"` challenge when it
 * is missing, unknown, expired or revoked. On success mcp-handler passes the AuthInfo to tools as
 * ctx.http.authInfo, with extra.creatorId set.
 * In dev (JUNE_DEV_AUTH=1) the header x-june-dev-creator: <uuid> is accepted instead.
 */
export function withJuneAuth(handler: Handler, options: JuneAuthOptions = {}): Handler {
  let wrapped: Handler | undefined;
  return (req) => {
    // Built on first request so importing the route never needs the environment.
    wrapped ??= withMcpAuth(
      handler,
      (r, token) => verify(r, token, options.devAuth ?? env().JUNE_DEV_AUTH === "1"),
      { required: true, resourceUrl: baseUrl() },
    );
    return wrapped(req);
  };
}

/** Extracts the creator id that withJuneAuth attached. Throws if the request is unauthenticated. */
export function creatorIdFrom(authInfo: unknown): string {
  const extra = (authInfo as { extra?: { creatorId?: unknown } } | undefined)?.extra;
  if (typeof extra?.creatorId === "string") return extra.creatorId;
  throw new Error("Not signed in to June");
}
