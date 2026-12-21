/**
 * Helpers for the auth tests: drive the real route handlers with Request objects, then clean up
 * every row we created so the suite can rerun against the same database.
 */
import { randomBytes } from "node:crypto";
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
const usedUsernames = new Set<string>();

/** A password that passes the NIST rules (15+ characters, not on the blocklist). */
export const TEST_PASSWORD = "plum kettle river 42";

/** A fresh lowercase username, tracked for cleanup. */
export function newUsername(prefix = "t"): string {
  const u = `${prefix}${randomBytes(6).toString("hex")}`;
  usedUsernames.add(u);
  return u;
}

export function trackUsername(username: string) {
  usedUsernames.add(username);
}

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

/** POSTs one /authorize step with the form's tx and the browser's cookies. */
export async function postStep(input: {
  tx: string;
  cookie?: string;
  step: string;
  fields?: Record<string, string>;
  ip?: string;
}) {
  const body = new URLSearchParams({ tx: input.tx, step: input.step, ...(input.fields ?? {}) });
  const headers: Record<string, string> = {
    "content-type": "application/x-www-form-urlencoded",
    "x-forwarded-for": input.ip ?? "198.51.100.7",
  };
  if (input.cookie) headers.cookie = input.cookie;
  return authorizePOST(new Request(`${baseUrl()}/authorize`, { method: "POST", headers, body }));
}

/** Reads the next screen's tx and the June session cookie (if one was set) from a step response. */
export async function readStep(res: Response) {
  const html = await res.text();
  const tx = html.match(/name="tx" value="([^"]+)"/)?.[1];
  const session = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0] ?? "")
    .find((c) => c.startsWith("june_dash=") && c.length > "june_dash=".length);
  return { html, tx, session };
}

/** Creates an account on the /authorize page. Returns the session cookie and the next tx. */
export async function signUpOnAuthorize(input: {
  tx: string;
  cookie?: string;
  username?: string;
  name?: string;
  ip?: string;
}) {
  const username = input.username ?? newUsername();
  const res = await postStep({
    tx: input.tx,
    cookie: input.cookie,
    step: "signup",
    ip: input.ip,
    fields: { name: input.name ?? "Test Creator", username, password: TEST_PASSWORD },
  });
  return { res, username, ...(await readStep(res)) };
}

/**
 * The handles step (a `key`, if given, is sent and must be ignored). Without a `session`, a fresh account is created first (sign-up on the
 * same page), the way a new creator connects; if that step fails its response is returned.
 */
export async function submitForm(input: {
  tx: string;
  cookie?: string;
  session?: string;
  key?: string;
  x?: string;
  ig?: string;
  ip?: string;
}) {
  let tx = input.tx;
  let session = input.session;
  if (!session) {
    const up = await signUpOnAuthorize({ tx, cookie: input.cookie, ip: input.ip });
    if (up.res.status !== 200 || !up.session || !up.tx) {
      return new Response(up.html, { status: up.res.status, headers: up.res.headers });
    }
    tx = up.tx;
    session = up.session;
  }
  const cookie = [input.cookie, session].filter(Boolean).join("; ");
  return postStep({
    tx,
    cookie,
    step: "setup",
    ip: input.ip,
    fields: { monid_key: input.key ?? "", x_handle: input.x ?? "", ig_handle: input.ig ?? "" },
  });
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

/** Runs GET /authorize, sign-up and the handles step (a new creator), and returns the code. */
export async function signIn(opts: {
  clientId: string;
  redirectUri?: string;
  /** Ignored by the server since the handles-only step (kept so older tests still read the same). */
  key?: string;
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
export async function getTokens(opts: { clientId: string; key?: string; x?: string; ig?: string }) {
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
    // Cascades to oauth_codes, oauth_tokens and sessions.
    await db().delete(schema.creators).where(inArray(schema.creators.monidKeyLookup, lookups));
  }
  if (usedUsernames.size > 0) {
    await db()
      .delete(schema.creators)
      .where(inArray(schema.creators.username, [...usedUsernames]));
  }
  if (createdClients.size > 0) {
    await db()
      .delete(schema.oauthClients)
      .where(inArray(schema.oauthClients.clientId, [...createdClients]));
  }
  usedKeys.clear();
  usedUsernames.clear();
  createdClients.clear();
}
