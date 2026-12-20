/**
 * GET/POST /authorize: the OAuth 2.1 authorization endpoint and June's one-box sign-in page.
 *
 * GET validates the authorization request (client, exact redirect_uri, response_type=code, PKCE
 * S256, RFC 8707 resource) and renders the form. The form carries a signed `tx` field that binds
 * it to those validated parameters and to a SameSite=Lax cookie, so a cross-site POST or a
 * tampered parameter is refused. POST checks the Monid key, upserts the creator, issues a
 * single-use code and redirects to the client with code, state and iss (RFC 9207).
 */
import { Handle } from "@/core/contracts";
import { ClientError, type OAuthClient, redirectUriMatches, resolveClient } from "./clients";
import { AUTHORIZE_FORM_TTL_S, baseUrl, isOurResource, issuer } from "./config";
import { upsertCreator } from "./creators";
import { randomToken, safeEqual, sha256Hex, sign } from "./crypto";
import { BodyTooLargeError, clientIp, parseCookies, readBodyText, repeatedParam } from "./http";
import { type FormErrors, pageHeaders, renderForm, renderProblem } from "./page";
import type { RateLimiter } from "./rate-limit";
import { CHALLENGE, issueCode } from "./tokens";

export type ValidateKey = (apiKey: string) => Promise<{ ok: true } | { ok: false; reason: string }>;

export interface AuthorizeDeps {
  /** validateMonidKey from @/monid in production; a fake in tests. */
  validateKey: ValidateKey;
  limiter: RateLimiter;
  /** Upper bound for the Monid check, so the page always answers. */
  validateTimeoutMs?: number;
}

const COOKIE = "june_authz";
const COOKIE_VALUE = /^[A-Za-z0-9_-]{43}$/;
const TX_PURPOSE = "authorize-form/v1";
const MAX_STATE = 2048;
const MAX_SCOPE = 1000;

/** The validated authorization request, carried through the form inside the signed tx. */
interface AuthzRequest {
  c: string; // client_id
  r: string; // redirect_uri
  s: string | null; // state
  cc: string; // code_challenge (S256)
  sc: string | null; // scope
  rs: string | null; // resource
}

interface SignedTx extends AuthzRequest {
  b: string; // sha256 of the browser cookie
  iat: number;
}

// ---------- helpers ----------

function html(body: string, status: number, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { ...pageHeaders(), ...headers } });
}

function problem(status: number, title: string, message: string, next?: string): Response {
  return html(
    renderProblem(title, message, next ?? "Go back to Claude and click Connect again."),
    status,
  );
}

function originOf(uri: string): string {
  return new URL(uri).origin;
}

/** RFC 6749 §4.1.2 / §4.1.2.1 redirect, always with iss (RFC 9207 §2). */
function redirectTo(
  redirectUri: string,
  params: Record<string, string | null | undefined>,
  status = 302,
): Response {
  const url = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v);
  url.searchParams.set("iss", issuer());
  return new Response(null, {
    status,
    headers: {
      Location: url.toString(),
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function errorRedirect(
  redirectUri: string,
  state: string | null,
  error: string,
  description: string,
) {
  return redirectTo(redirectUri, { error, error_description: description, state });
}

function cookieHeader(value: string): string {
  const secure = baseUrl().startsWith("https://") ? "; Secure" : "";
  return `${COOKIE}=${value}; Path=/authorize; Max-Age=${AUTHORIZE_FORM_TTL_S}; HttpOnly; SameSite=Lax${secure}`;
}

function encodeTx(tx: SignedTx): string {
  const payload = Buffer.from(JSON.stringify(tx), "utf8").toString("base64url");
  return `${payload}.${sign(TX_PURPOSE, payload)}`;
}

function decodeTx(value: string | null, cookie: string | undefined): SignedTx | null {
  if (!value || !cookie || !COOKIE_VALUE.test(cookie)) return null;
  const [payload, mac, extra] = value.split(".");
  if (!payload || !mac || extra !== undefined) return null;
  if (!safeEqual(mac, sign(TX_PURPOSE, payload))) return null;
  try {
    const tx = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as SignedTx;
    const age = Math.floor(Date.now() / 1000) - tx.iat;
    if (!(age >= 0 && age <= AUTHORIZE_FORM_TTL_S)) return null;
    if (!safeEqual(tx.b, sha256Hex(cookie))) return null;
    return tx;
  } catch {
    return null;
  }
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

function formView(client: OAuthClient, redirectUri: string) {
  const host = new URL(redirectUri).host;
  const loopbackOnly = client.redirectUris.every((u) => {
    try {
      return LOOPBACK.has(new URL(u).hostname);
    } catch {
      return false;
    }
  });
  return { clientName: client.clientName?.trim() || host, redirectHost: host, loopbackOnly };
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

async function loadClient(clientId: string): Promise<OAuthClient | Response> {
  try {
    const client = await resolveClient(clientId);
    if (client) return client;
  } catch (err) {
    if (!(err instanceof ClientError)) throw err;
    return problem(
      400,
      "We couldn't start sign-in",
      `The app that sent you here has a problem with its sign-in details (${err.message}).`,
    );
  }
  return problem(
    400,
    "We couldn't start sign-in",
    "We don't recognize the app that sent you here. It may need to reconnect.",
  );
}

/** Handle field: empty means "not given"; otherwise it must pass the shared Handle schema. */
function parseHandle(raw: string): { value: string | null; error?: string } {
  if (!raw.trim() || raw.trim() === "@") return { value: null };
  const parsed = Handle.safeParse(raw);
  if (!parsed.success) {
    return { value: null, error: "Use letters, numbers, dots or underscores (up to 30)." };
  }
  return { value: parsed.data };
}

// ---------- handlers ----------

export function createAuthorizeHandlers(deps: AuthorizeDeps) {
  const timeoutMs = deps.validateTimeoutMs ?? 8_000;

  async function handleGet(req: Request): Promise<Response> {
    const q = new URL(req.url).searchParams;
    const dup = repeatedParam(q);
    const clientId = q.get("client_id");
    const redirectUri = q.get("redirect_uri");
    if (!clientId || dup === "client_id") {
      return problem(400, "We couldn't start sign-in", "This sign-in link is missing its app id.");
    }
    const client = await loadClient(clientId);
    if (client instanceof Response) return client;
    if (
      !redirectUri ||
      dup === "redirect_uri" ||
      !redirectUriMatches(client.redirectUris, redirectUri)
    ) {
      // RFC 6749 §4.1.2.1: never redirect to an unverified redirect_uri.
      return problem(
        400,
        "We couldn't start sign-in",
        "The app's return address doesn't match the one it registered, so we stopped here to keep you safe.",
      );
    }

    const state = q.get("state");
    if (dup)
      return errorRedirect(redirectUri, state, "invalid_request", `${dup} was sent more than once`);
    if (state && state.length > MAX_STATE) {
      return errorRedirect(redirectUri, null, "invalid_request", "state is too long");
    }
    if (q.get("response_type") !== "code") {
      return errorRedirect(
        redirectUri,
        state,
        "unsupported_response_type",
        'response_type must be "code"',
      );
    }
    const challenge = q.get("code_challenge");
    if (!challenge || !CHALLENGE.test(challenge)) {
      return errorRedirect(
        redirectUri,
        state,
        "invalid_request",
        "code_challenge (PKCE S256) is required",
      );
    }
    if (q.get("code_challenge_method") !== "S256") {
      return errorRedirect(
        redirectUri,
        state,
        "invalid_request",
        "code_challenge_method must be S256",
      );
    }
    const resource = q.get("resource");
    if (resource !== null && !isOurResource(resource)) {
      return errorRedirect(
        redirectUri,
        state,
        "invalid_target",
        "resource must be this server's MCP URL",
      );
    }
    const scope = q.get("scope");
    if (scope && scope.length > MAX_SCOPE) {
      return errorRedirect(redirectUri, state, "invalid_scope", "scope is too long");
    }

    const existing = parseCookies(req.headers.get("cookie")).get(COOKIE);
    const cookie = existing && COOKIE_VALUE.test(existing) ? existing : randomToken();
    const tx = encodeTx({
      c: client.clientId,
      r: redirectUri,
      s: state,
      cc: challenge,
      sc: scope || null,
      rs: resource,
      b: sha256Hex(cookie),
      iat: Math.floor(Date.now() / 1000),
    });
    return new Response(renderForm({ ...formView(client, redirectUri), tx }), {
      status: 200,
      headers: { ...pageHeaders(originOf(redirectUri)), "Set-Cookie": cookieHeader(cookie) },
    });
  }

  async function handlePost(req: Request): Promise<Response> {
    if (!deps.limiter.take(clientIp(req))) {
      return problem(
        429,
        "Let's take a short break",
        "There were too many sign-in tries from your network in a few minutes.",
        "Wait a couple of minutes, then go back to Claude and click Connect again.",
      );
    }

    let body: URLSearchParams;
    try {
      body = new URLSearchParams(await readBodyText(req, 16 * 1024));
    } catch (err) {
      if (err instanceof BodyTooLargeError) {
        return problem(413, "That was too much text", "The form was larger than we expected.");
      }
      throw err;
    }

    const tx = decodeTx(body.get("tx"), parseCookies(req.headers.get("cookie")).get(COOKIE));
    if (!tx) {
      return problem(
        400,
        "This sign-in page expired",
        "For your safety, each sign-in page only works for a short while and only in the browser that opened it.",
      );
    }
    const client = await loadClient(tx.c);
    if (client instanceof Response) return client;
    if (!redirectUriMatches(client.redirectUris, tx.r)) {
      return problem(
        400,
        "We couldn't finish sign-in",
        "The app's return address changed while you were signing in.",
      );
    }

    const view = formView(client, tx.r);
    const headers = pageHeaders(originOf(tx.r));
    const rawKey = (body.get("monid_key") ?? "").trim();
    const rawX = body.get("x_handle") ?? "";
    const rawIg = body.get("ig_handle") ?? "";
    const x = parseHandle(rawX);
    const ig = parseHandle(rawIg);

    const errors: FormErrors = {};
    if (x.error) errors.x = x.error;
    if (ig.error) errors.ig = ig.error;
    if (!x.error && !ig.error && !x.value && !ig.value) {
      errors.handles = "Add your X or Instagram handle (at least one).";
    }
    if (!rawKey) errors.key = "Paste your Monid key.";
    else if (rawKey.length < 8 || rawKey.length > 512 || /\s/.test(rawKey)) {
      errors.key = "That doesn't look like a Monid key. Copy it again from app.monid.ai.";
    }

    const again = (status: number, errs: FormErrors) =>
      new Response(
        renderForm({
          ...view,
          tx: body.get("tx") ?? "",
          values: { x: rawX.slice(0, 31), ig: rawIg.slice(0, 31) },
          errors: errs,
          keyCleared: rawKey.length > 0,
        }),
        { status, headers },
      );

    if (Object.keys(errors).length > 0) return again(400, errors);

    let check: Awaited<ReturnType<ValidateKey>>;
    try {
      check = await withTimeout(deps.validateKey(rawKey), timeoutMs);
    } catch {
      // Never include the key or the upstream error text: it could echo the key.
      return again(503, {
        form: "We couldn't reach Monid just now. Nothing is wrong with your details; please try again in a moment.",
      });
    }
    if (!check.ok) {
      const reason = check.reason.split(rawKey).join("…").trim().slice(0, 200);
      return again(400, {
        key: `Monid didn't accept this key${reason ? `: ${reason}` : "."} Check it at app.monid.ai and paste it again.`,
      });
    }

    const creator = await upsertCreator({
      monidApiKey: rawKey,
      xHandle: x.value,
      igHandle: ig.value,
    });
    const code = await issueCode({
      clientId: client.clientId,
      creatorId: creator.id,
      redirectUri: tx.r,
      codeChallenge: tx.cc,
      scope: tx.sc,
      resource: tx.rs,
    });
    // 303 so the browser follows with GET (RFC 9110 §15.4.4).
    return redirectTo(tx.r, { code, state: tx.s }, 303);
  }

  return { GET: handleGet, POST: handlePost };
}
