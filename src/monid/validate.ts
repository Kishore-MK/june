/**
 * validateMonidKey: proves a pasted key works without spending credit.
 *
 * Uses GET /v1/auth/whoami (https://monid.ai/openapi.json): it needs no scope, returns the key's
 * `credential.scopes`, and is not billed. June needs runs:create (POST /v1/run) and runs:get
 * (polling async runs), granted directly or through `runs:*` or `*`.
 */
import { isRecord } from "./normalize";
import { type FetchLike, MONID_API } from "./run";

export const KEY_REASONS = {
  invalid: "That key didn't work. Copy it again from app.monid.ai",
  noRunScope: "That key can't run endpoints (missing runs:create scope)",
  noGetScope: "That key can't read run results (missing runs:get scope)",
  noWorkspace: "That key isn't linked to a Monid workspace. Make a new key at app.monid.ai",
  busy: "Monid is busy right now. Try again in a minute",
  unreachable: "Couldn't reach Monid to check the key. Try again in a moment",
} as const;

export interface ValidateDeps {
  fetch?: FetchLike;
  baseUrl?: string;
  /** The sign-in page waits on this; default 4 500 ms. */
  timeoutMs?: number;
  now?: () => number;
}

function hasScope(scopes: unknown[], scope: string): boolean {
  const [resource] = scope.split(":");
  return scopes.includes("*") || scopes.includes(`${resource}:*`) || scopes.includes(scope);
}

/** Checks a pasted key with a free call. Used by the sign-in page before we store anything. */
export async function validateMonidKey(
  apiKey: string,
  deps: ValidateDeps = {},
): Promise<{ ok: true } | { ok: false; reason: string }> {
  // Printable ASCII, no spaces: anything else cannot be a key and must not reach a header.
  if (typeof apiKey !== "string" || !/^[\x21-\x7e]{8,512}$/.test(apiKey)) {
    return { ok: false, reason: KEY_REASONS.invalid };
  }
  const f = deps.fetch ?? fetch;
  let res: Response;
  try {
    res = await f(`${deps.baseUrl ?? MONID_API}/v1/auth/whoami`, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
      signal: AbortSignal.timeout(deps.timeoutMs ?? 4500),
    });
  } catch {
    return { ok: false, reason: KEY_REASONS.unreachable };
  }
  if (res.status === 401) return { ok: false, reason: KEY_REASONS.invalid };
  if (res.status === 403) return { ok: false, reason: KEY_REASONS.noWorkspace };
  if (res.status === 429) return { ok: false, reason: KEY_REASONS.busy };
  if (!res.ok) return { ok: false, reason: KEY_REASONS.unreachable };

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    return { ok: false, reason: KEY_REASONS.unreachable };
  }
  const cred = isRecord(body) ? body.credential : undefined;
  if (!isRecord(cred)) return { ok: false, reason: KEY_REASONS.unreachable };
  if (typeof cred.expiresAt === "string") {
    const exp = Date.parse(cred.expiresAt);
    if (!Number.isNaN(exp) && exp <= (deps.now ?? Date.now)()) {
      return { ok: false, reason: KEY_REASONS.invalid };
    }
  }
  const scopes = Array.isArray(cred.scopes) ? cred.scopes : [];
  if (!hasScope(scopes, "runs:create")) return { ok: false, reason: KEY_REASONS.noRunScope };
  if (!hasScope(scopes, "runs:get")) return { ok: false, reason: KEY_REASONS.noGetScope };
  return { ok: true };
}
