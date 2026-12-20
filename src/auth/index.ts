/**
 * Auth workstream (feat/auth) owns this folder. See plans/05-auth-and-security.md.
 * Contract used by app/mcp/route.ts and by the tools glue:
 */
export type JuneAuth = { creatorId: string };

type Handler = (req: Request) => Promise<Response>;

/**
 * Wraps the MCP handler. Verifies the bearer token (opaque, sha256-hashed in oauth_tokens) and
 * answers 401 with an RFC 9728 WWW-Authenticate challenge when it is missing or invalid.
 * Attaches { creatorId } so tool handlers can read it from ctx.http?.authInfo.
 * In dev (JUNE_DEV_AUTH=1) the header x-june-dev-creator: <uuid> is accepted instead.
 */
export function withJuneAuth(handler: Handler): Handler {
  // TODO(feat/auth): replace this pass-through with real verification.
  return handler;
}

/** Extracts the creator id that withJuneAuth attached. Throws if the request is unauthenticated. */
export function creatorIdFrom(authInfo: unknown): string {
  const extra = (authInfo as { extra?: { creatorId?: unknown } } | undefined)?.extra;
  if (typeof extra?.creatorId === "string") return extra.creatorId;
  throw new Error("Not signed in to June");
}
