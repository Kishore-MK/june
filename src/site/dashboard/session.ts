/**
 * Dashboard session glue. Sessions are server-side rows (src/auth/sessions.ts): the `june_dash`
 * cookie holds a random token whose sha256 is stored, so signing out really revokes it.
 */
import { baseUrl } from "@/auth/config";

export {
  clearedSessionCookie,
  createSession,
  readSession,
  revokeSession,
  SESSION_COOKIE,
  SESSION_TTL_S,
  sessionCookie,
  sessionFromRequest,
  sessionToken,
} from "@/auth/sessions";

/**
 * CSRF guard for June's POST forms: the request must come from June's own pages.
 * Browsers send Origin on every POST; Sec-Fetch-Site covers the rare case where it is "null".
 */
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (origin && origin !== "null") return origin === new URL(baseUrl()).origin;
  return req.headers.get("sec-fetch-site") === "same-origin";
}

/** A 303 to a path on June's public URL (never the internal request URL). */
export function redirectTo(path: string, cookie?: string): Response {
  const headers = new Headers({ location: `${baseUrl()}${path}`, "cache-control": "no-store" });
  if (cookie) headers.append("set-cookie", cookie);
  return new Response(null, { status: 303, headers });
}
