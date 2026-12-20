/**
 * checkMonidKey (behind validateMonidKey): proves a pasted key works without spending credit.
 * The sign-in page shows `reason` to the creator, so reasons are short and non-technical.
 *
 * Uses GET /v1/auth/whoami (https://monid.ai/openapi.json): it needs no scope, returns the key's
 * `credential.scopes`, and is not billed. June needs runs:create (POST /v1/run) and runs:get
 * (polling async runs), granted directly or through `runs:*` or `*`.
 */
import { isRecord } from "./normalize";
import { type FetchLike, MONID_API } from "./run";

export const KEY_REASONS = {
  invalid: "That key didn't work. Copy it again from app.monid.ai.",
  /** Missing runs:create or runs:get (June starts runs and reads their results). */
  noRunAccess: "That key can't fetch data. Make a new key with full access at app.monid.ai.",
  noWorkspace: "That key isn't linked to a Monid account. Make a new key at app.monid.ai.",
  busy: "Monid is busy right now. Try again in a minute.",
  unreachable: "We couldn't reach Monid. Try again in a moment.",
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

/** validateMonidKey's implementation, with injectable fetch and clock (tests use this directly). */
export async function checkMonidKey(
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
  if (!hasScope(scopes, "runs:create") || !hasScope(scopes, "runs:get")) {
    return { ok: false, reason: KEY_REASONS.noRunAccess };
  }
  return { ok: true };
}
