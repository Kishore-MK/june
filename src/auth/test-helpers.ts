/**
 * Helpers for the auth tests: drive the real route handlers with Request objects, then clean up
 * every row we created so the suite can rerun against the same database.
 */
import { inArray } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { GET as authorizeGET, POST as authorizePOST } from "../../app/authorize/route";
import { POST as registerPOST } from "../../app/oauth/register/route";
import { POST as tokenPOST } from "../../app/oauth/token/route";
import { baseUrl } from "./config";
import { keyLookup, pkceChallenge, randomToken } from "./crypto";

export const CLAUDE_CALLBACK = "https://claude.ai/api/mcp/auth_callback";

const createdClients = new Set<string>();
const usedKeys = new Set<string>();

export function trackClient(clientId: string) {
  createdClients.add(clientId);
}

/** A fake Monid key (never a real one). The mocked validator rejects keys containing "bad". */
export function fakeKey(prefix = "fake_monid"): string {
  const key = `${prefix}_${randomToken(18)}`;
  usedKeys.add(key);
  return key;
}

export function pkce() {
  const verifier = randomToken(48);
  return { verifier, challenge: pkceChallenge(verifier) };
}

export async function register(redirectUris: string[] = [CLAUDE_CALLBACK], extra = {}) {
  const res = await registerPOST(
    new Request(`${baseUrl()}/oauth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "Claude", redirect_uris: redirectUris, ...extra }),
    }),
  );
  const body = (await res.json()) as Record<string, unknown>;
  if (typeof body.client_id === "string") trackClient(body.client_id);
  return { res, body };
}

export async function registerClientId(redirectUris?: string[]): Promise<string> {
  const { body } = await register(redirectUris);
  return body.client_id as string;
}

export function authorizeUrl(params: Record<string, string | undefined>): string {
  const url = new URL(`${baseUrl()}/authorize`);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, v);
  return url.toString();
}

export async function openAuthorize(params: Record<string, string | undefined>, cookie?: string) {
  const res = await authorizeGET(
    new Request(authorizeUrl(params), { headers: cookie ? { cookie } : {} }),
  );
  const html = await res.text();
  const tx = html.match(/name="tx" value="([^"]+)"/)?.[1];
  const setCookie = res.headers.get("set-cookie");
  return { res, html, tx, cookie: setCookie?.split(";")[0] };
}

export async function submitForm(input: {
  tx: string;
  cookie?: string;
  key?: string;
  x?: string;
  ig?: string;
  ip?: string;
}) {
  const body = new URLSearchParams({
    tx: input.tx,
    monid_key: input.key ?? "",
    x_handle: input.x ?? "",
    ig_handle: input.ig ?? "",
  });
  const headers: Record<string, string> = {
    "content-type": "application/x-www-form-urlencoded",
    "x-forwarded-for": input.ip ?? "198.51.100.7",
  };
  if (input.cookie) headers.cookie = input.cookie;
  return authorizePOST(new Request(`${baseUrl()}/authorize`, { method: "POST", headers, body }));
}

export async function token(params: Record<string, string>) {
  const res = await tokenPOST(
    new Request(`${baseUrl()}/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params),
    }),
  );
  return { res, body: (await res.json()) as Record<string, unknown> };
}

/** Runs GET + POST /authorize and returns the code from the redirect. */
export async function signIn(opts: {
  clientId: string;
  redirectUri?: string;
  key: string;
  x?: string;
  ig?: string;
  state?: string;
  resource?: string;
}) {
  const redirectUri = opts.redirectUri ?? CLAUDE_CALLBACK;
  const { verifier, challenge } = pkce();
  const page = await openAuthorize({
    response_type: "code",
    client_id: opts.clientId,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: opts.state ?? "state-123",
    resource: opts.resource ?? `${baseUrl()}/mcp`,
  });
  if (!page.tx || !page.cookie) throw new Error(`authorize page failed: ${page.res.status}`);
  const res = await submitForm({
    tx: page.tx,
    cookie: page.cookie,
    key: opts.key,
    x: opts.x,
    ig: opts.ig,
  });
  const location = res.headers.get("location");
  if (res.status !== 303 || !location) throw new Error(`sign-in failed: ${res.status}`);
  const url = new URL(location);
  return { code: url.searchParams.get("code") ?? "", url, verifier, redirectUri };
}

/** Full flow: sign in and exchange the code. */
export async function getTokens(opts: { clientId: string; key: string; x?: string; ig?: string }) {
  const s = await signIn(opts);
  const t = await token({
    grant_type: "authorization_code",
    code: s.code,
    client_id: opts.clientId,
    redirect_uri: s.redirectUri,
    code_verifier: s.verifier,
    resource: `${baseUrl()}/mcp`,
  });
  if (t.res.status !== 200) throw new Error(`token exchange failed: ${JSON.stringify(t.body)}`);
  return t.body as { access_token: string; refresh_token: string; expires_in: number };
}

export async function cleanup() {
  const lookups = [...usedKeys].map((k) => keyLookup(k));
  if (lookups.length > 0) {
    // Cascades to oauth_codes and oauth_tokens.
    await db().delete(schema.creators).where(inArray(schema.creators.monidKeyLookup, lookups));
  }
  if (createdClients.size > 0) {
    await db()
      .delete(schema.oauthClients)
      .where(inArray(schema.oauthClients.clientId, [...createdClients]));
  }
  usedKeys.clear();
  createdClients.clear();
}
