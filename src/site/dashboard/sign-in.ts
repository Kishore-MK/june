/**
 * POST /dashboard/sign-in: the creator pastes the Monid key they connected June with.
 * The key finds its creator through the existing HMAC lookup; only then is it checked with Monid
 * (free whoami call), so a key the creator has since revoked no longer opens the old account, and
 * the form can't be used to test random keys against Monid.
 */
import { keyLookup } from "@/auth/crypto";
import { clientIp, readParams } from "@/auth/http";
import { createRateLimiter } from "@/auth/rate-limit";
import { creatorIdForKeyLookup } from "./data";
import { createSession, isSameOrigin, redirectTo, sessionCookie } from "./session";

export type ValidateKey = (apiKey: string) => Promise<{ ok: true } | { ok: false; reason: string }>;

export function createSignInHandler(deps: { validateKey: ValidateKey; timeoutMs?: number }) {
  // Per IP: 10 tries, one more a minute. The global ceiling holds even when X-Forwarded-For is
  // spoofed (only Vercel overwrites it).
  const perIp = createRateLimiter({ capacity: 10, refillPerSecond: 1 / 60 });
  const global = createRateLimiter({ capacity: 120, refillPerSecond: 1 });
  const timeoutMs = deps.timeoutMs ?? 8000;

  return async function signIn(req: Request): Promise<Response> {
    if (!isSameOrigin(req)) return redirectTo("/dashboard?error=expired");
    if (!perIp.take(clientIp(req)) || !global.take("all")) {
      return redirectTo("/dashboard?error=slow");
    }
    const params = await readParams(req, 4 * 1024).catch(() => null);
    const key = params?.get("monid_key")?.trim() ?? "";
    if (key.length < 8 || key.length > 256) return redirectTo("/dashboard?error=key");
    const creatorId = await creatorIdForKeyLookup(keyLookup(key));
    if (!creatorId) return redirectTo("/dashboard?error=unknown");
    let check: Awaited<ReturnType<ValidateKey>>;
    try {
      check = await Promise.race([
        deps.validateKey(key),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("timeout")), timeoutMs),
        ),
      ]);
    } catch {
      return redirectTo("/dashboard?error=monid");
    }
    if (!check.ok) return redirectTo("/dashboard?error=revoked");
    return redirectTo("/dashboard", sessionCookie(createSession(creatorId)));
  };
}
