/**
 * Browser sessions for June accounts, shared by the dashboard and /authorize.
 * The cookie holds a random 32-byte token (base64url); only its sha256 is stored in `sessions`,
 * so a database leak does not hand out sessions, and deleting the row really signs the browser out.
 * Cookie: HttpOnly, SameSite=Lax, Path=/, Secure on https, 7 days.
 */
import { and, eq, gt, lte } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { baseUrl } from "./config";
import { randomToken, sha256Hex } from "./crypto";
import { parseCookies } from "./http";

export const SESSION_COOKIE = "june_dash";
export const SESSION_TTL_S = 7 * 24 * 60 * 60;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Starts a session for `creatorId` and returns the cookie token (never stored in plain form). */
export async function createSession(creatorId: string, now = new Date()): Promise<string> {
  const token = randomToken(32);
  const t = schema.sessions;
  // Housekeeping: drop this creator's expired sessions while we are here.
  await db()
    .delete(t)
    .where(and(eq(t.creatorId, creatorId), lte(t.expiresAt, now)));
  await db()
    .insert(t)
    .values({
      tokenHash: sha256Hex(token),
      creatorId,
      expiresAt: new Date(now.getTime() + SESSION_TTL_S * 1000),
    });
  return token;
}

/** The creator id for a cookie token, or null if it is missing, malformed, unknown or expired. */
export async function readSession(token: string | undefined | null): Promise<string | null> {
  if (!token || !TOKEN.test(token)) return null;
  const t = schema.sessions;
  const [row] = await db()
    .select({ creatorId: t.creatorId })
    .from(t)
    .where(and(eq(t.tokenHash, sha256Hex(token)), gt(t.expiresAt, new Date())))
    .limit(1);
  return row?.creatorId ?? null;
}

/** Deletes the session behind a cookie token. Safe to call with anything. */
export async function revokeSession(token: string | undefined | null): Promise<void> {
  if (!token || !TOKEN.test(token)) return;
  await db()
    .delete(schema.sessions)
    .where(eq(schema.sessions.tokenHash, sha256Hex(token)));
}

export function sessionToken(req: Request): string | undefined {
  return parseCookies(req.headers.get("cookie")).get(SESSION_COOKIE);
}

/** The signed-in creator id from a request's Cookie header (one DB lookup), or null. */
export function sessionFromRequest(req: Request): Promise<string | null> {
  return readSession(sessionToken(req));
}

function secureFlag(): string {
  return baseUrl().startsWith("https://") ? "; Secure" : "";
}

export function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_S}${secureFlag()}`;
}

export function clearedSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag()}`;
}
