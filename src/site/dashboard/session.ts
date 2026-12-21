/**
 * The dashboard's sign-in cookie. Stateless and signed: `v1.<creatorId>.<expires>.<sig>`, where
 * sig = HMAC-SHA256 with a purpose-bound subkey of JUNE_ENC_KEY, base64url. It holds no secret,
 * only who is signed in and until when. HttpOnly, SameSite=Lax, Secure on https.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { baseUrl } from "@/auth/config";
import { isUuid } from "@/auth/creators";
import { subkey } from "@/auth/crypto";
import { parseCookies } from "@/auth/http";

export const SESSION_COOKIE = "june_dash";
export const SESSION_TTL_S = 7 * 24 * 60 * 60;

function sign(payload: string): string {
  return createHmac("sha256", subkey("dashboard-session/v1")).update(payload).digest("base64url");
}

/** A signed session value for `creatorId`, valid for SESSION_TTL_S from `now`. */
export function createSession(creatorId: string, now = Date.now()): string {
  const expires = Math.floor(now / 1000) + SESSION_TTL_S;
  const payload = `v1.${creatorId}.${expires}`;
  return `${payload}.${sign(payload)}`;
}

/** The creator id in a session value, or null if it is missing, expired, malformed or forged. */
export function readSession(value: string | undefined | null, now = Date.now()): string | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return null;
  const [, creatorId, expires, sig] = parts as [string, string, string, string];
  if (!isUuid(creatorId) || !/^\d{1,12}$/.test(expires)) return null;
  if (Number(expires) * 1000 <= now) return null;
  const want = Buffer.from(sign(`v1.${creatorId}.${expires}`));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  return creatorId;
}

/** The signed-in creator id from a request's Cookie header, or null. */
export function sessionFromRequest(req: Request): string | null {
  return readSession(parseCookies(req.headers.get("cookie")).get(SESSION_COOKIE));
}

function secureFlag(): string {
  return baseUrl().startsWith("https://") ? "; Secure" : "";
}

export function sessionCookie(value: string): string {
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_S}${secureFlag()}`;
}

export function clearedSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag()}`;
}

/**
 * CSRF guard for the dashboard's POST forms: the request must come from June's own pages.
 * Browsers send Origin on every POST; Sec-Fetch-Site covers the rare case where it is "null".
 */
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (origin && origin !== "null") return origin === new URL(baseUrl()).origin;
  return req.headers.get("sec-fetch-site") === "same-origin";
}

/** A 303 to a dashboard path on June's public URL (never the internal request URL). */
export function redirectTo(path: string, cookie?: string): Response {
  const headers = new Headers({ location: `${baseUrl()}${path}`, "cache-control": "no-store" });
  if (cookie) headers.append("set-cookie", cookie);
  return new Response(null, { status: 303, headers });
}
