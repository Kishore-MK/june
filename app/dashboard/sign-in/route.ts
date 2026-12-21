import { keyLookup } from "@/auth/crypto";
import { clientIp, readParams } from "@/auth/http";
import { createRateLimiter } from "@/auth/rate-limit";
import { creatorIdForKeyLookup } from "@/site/dashboard/data";
import { createSession, isSameOrigin, redirectTo, sessionCookie } from "@/site/dashboard/session";

/** 10 tries per IP, one more every minute: a Monid key can't be guessed through this form. */
const limiter = createRateLimiter({ capacity: 10, refillPerSecond: 1 / 60 });

/** Sign in to the dashboard with the Monid key the creator connected June with. */
export async function POST(req: Request) {
  if (!isSameOrigin(req)) return redirectTo("/dashboard?error=expired");
  if (!limiter.take(clientIp(req))) return redirectTo("/dashboard?error=slow");
  const params = await readParams(req, 4 * 1024).catch(() => null);
  const key = params?.get("monid_key")?.trim() ?? "";
  if (key.length < 8 || key.length > 256) return redirectTo("/dashboard?error=key");
  const creatorId = await creatorIdForKeyLookup(keyLookup(key));
  if (!creatorId) return redirectTo("/dashboard?error=unknown");
  return redirectTo("/dashboard", sessionCookie(createSession(creatorId)));
}
