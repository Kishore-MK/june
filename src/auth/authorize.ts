/**
 * GET/POST /authorize: the OAuth 2.1 authorization endpoint and the page Claude opens to connect June.
 *
 * GET validates the authorization request (client, exact redirect_uri, response_type=code, PKCE
 * S256, RFC 8707 resource) and renders the screen for this browser: sign in (or create an account)
 * when there is no June session, the Monid key step when the account has no key yet, otherwise
 * "Continue as …". Every form carries a signed `tx` field that binds it to those validated
 * parameters and to a SameSite=Lax cookie, so a cross-site POST or a tampered parameter is refused.
 * POST runs one step (`step` field) and either renders the next screen or, on Allow / after the key
 * step, issues a single-use code and redirects to the client with code, state and iss (RFC 9207).
 */
import {
  type Account,
  allowSignIn,
  allowSignUp,
  createAccount,
  loadAccount,
  saveMonidKey,
  verifyLogin,
} from "./accounts";
import { ClientError, type OAuthClient, redirectUriMatches, resolveClient } from "./clients";
import { AUTHORIZE_FORM_TTL_S, baseUrl, isOurResource, issuer } from "./config";
import { randomToken, safeEqual, sha256Hex, sign } from "./crypto";
import { BodyTooLargeError, clientIp, parseCookies, readBodyText, repeatedParam } from "./http";
import {
  type AppView,
  type FieldErrors,
  pageHeaders,
  renderContinue,
  renderProblem,
  renderSetup,
  renderSignIn,
  renderSignUp,
} from "./page";
import { checkPassword, parseName, parseUsername } from "./password";
import type { RateLimiter } from "./rate-limit";
import {
  clearedSessionCookie,
  createSession,
  readSession,
  revokeSession,
  SESSION_COOKIE,
  sessionCookie,
} from "./sessions";
import { checkKey, parseSetup, SETUP_MESSAGES, setupField, type ValidateKey } from "./setup";
import { CHALLENGE, issueCode } from "./tokens";

export type { ValidateKey } from "./setup";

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
const LIMITED_STEPS = new Set(["signin", "signup", "setup"]);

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

/** The signed-in June account for this browser (june_dash cookie, Path=/), or null. */
async function sessionAccount(req: Request): Promise<Account | null> {
  const creatorId = await readSession(parseCookies(req.headers.get("cookie")).get(SESSION_COOKIE));
  return creatorId ? loadAccount(creatorId) : null;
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
    const view: AppView = { ...formView(client, redirectUri), tx };
    const account = await sessionAccount(req);
    const page = !account
      ? renderSignIn(view)
      : account.hasKey
        ? renderContinue(view, account)
        : renderSetup(view, account);
    return new Response(page, {
      status: 200,
      headers: { ...pageHeaders(originOf(redirectUri)), "Set-Cookie": cookieHeader(cookie) },
    });
  }

  async function handlePost(req: Request): Promise<Response> {
    let body: URLSearchParams;
    try {
      body = new URLSearchParams(await readBodyText(req, 16 * 1024));
    } catch (err) {
      if (err instanceof BodyTooLargeError) {
        return problem(413, "That was too much text", "The form was larger than we expected.");
      }
      throw err;
    }

    // Steps that check a password, create an account or call Monid are throttled per IP first.
    const step = body.get("step") ?? "";
    const ip = clientIp(req);
    if (LIMITED_STEPS.has(step) && !deps.limiter.take(ip)) {
      return problem(
        429,
        "Let's take a short break",
        "There were too many sign-in tries from your network in a few minutes.",
        "Wait a couple of minutes, then go back to Claude and click Connect again.",
      );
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

    // Re-sign the tx on every screen so a multi-step visit never runs out of time mid-way.
    const view: AppView = {
      ...formView(client, tx.r),
      tx: encodeTx({ ...tx, iat: Math.floor(Date.now() / 1000) }),
    };
    const headers = pageHeaders(originOf(tx.r));
    const show = (page: string, status = 200, cookies: string[] = []) => {
      const h = new Headers(headers);
      for (const c of cookies) h.append("Set-Cookie", c);
      return new Response(page, { status, headers: h });
    };
    const slow = (render: (e: FieldErrors) => string) =>
      show(render({ form: "Too many tries. Wait a few minutes, then try again." }), 429);
    const issue = async (creatorId: string) => {
      const code = await issueCode({
        clientId: client.clientId,
        creatorId,
        redirectUri: tx.r,
        codeChallenge: tx.cc,
        scope: tx.sc,
        resource: tx.rs,
      });
      // 303 so the browser follows with GET (RFC 9110 §15.4.4).
      return redirectTo(tx.r, { code, state: tx.s }, 303);
    };
    /** The screen after signing in or up: the key step if needed, else Continue. */
    const next = (account: Account, cookies: string[] = []) =>
      show(
        account.hasKey ? renderContinue(view, account) : renderSetup(view, account),
        200,
        cookies,
      );

    const sessionTok = parseCookies(req.headers.get("cookie")).get(SESSION_COOKIE);
    const account = await sessionAccount(req);

    if (step === "view_signup") return show(renderSignUp(view));
    if (step === "view_signin") return show(renderSignIn(view));
    if (step === "switch") {
      await revokeSession(sessionTok);
      return show(renderSignIn(view), 200, [clearedSessionCookie()]);
    }

    if (step === "signin") {
      const rawUser = body.get("username") ?? "";
      const username = parseUsername(rawUser);
      const password = body.get("password") ?? "";
      const values = { username: rawUser.slice(0, 24) };
      if (!allowSignIn(ip, username.ok ? username.value : "?")) {
        return slow((e) => renderSignIn(view, values, e));
      }
      const creatorId =
        username.ok && password && password.length <= 1024
          ? await verifyLogin(username.value, password)
          : null;
      const signedIn = creatorId ? await loadAccount(creatorId) : null;
      if (!creatorId || !signedIn) {
        return show(renderSignIn(view, values, { form: "Wrong username or password." }), 400);
      }
      return next(signedIn, [sessionCookie(await createSession(creatorId))]);
    }

    if (step === "signup") {
      const values = {
        name: (body.get("name") ?? "").slice(0, 60),
        username: (body.get("username") ?? "").slice(0, 24),
      };
      const name = parseName(body.get("name") ?? "");
      const username = parseUsername(body.get("username") ?? "");
      const password = checkPassword(body.get("password") ?? "", {
        username: username.ok ? username.value : undefined,
        name: name.ok ? name.value : undefined,
      });
      const errors: FieldErrors = {};
      if (!name.ok) errors.name = name.error;
      if (!username.ok) errors.username = username.error;
      if (!password.ok) errors.password = password.error;
      if (Object.keys(errors).length > 0 || !name.ok || !username.ok || !password.ok) {
        return show(renderSignUp(view, values, errors), 400);
      }
      if (!allowSignUp(ip)) {
        return slow((e) => renderSignUp(view, values, e));
      }
      const made = await createAccount({
        name: name.value,
        username: username.value,
        password: password.value,
      });
      if (!made.ok) {
        return show(
          renderSignUp(view, values, { username: "That username is taken. Try another." }),
          400,
        );
      }
      const fresh = await loadAccount(made.id);
      if (!fresh) throw new Error("Account vanished right after sign-up");
      return next(fresh, [sessionCookie(await createSession(made.id))]);
    }

    // Every step below needs a signed-in account.
    if (!account) {
      return show(renderSignIn(view, {}, { form: "Sign in to continue." }), 401);
    }

    if (step === "setup") {
      const values = {
        x: (body.get("x_handle") ?? "").slice(0, 31),
        ig: (body.get("ig_handle") ?? "").slice(0, 31),
      };
      const keyGiven = (body.get("monid_key") ?? "").trim().length > 0;
      const again = (status: number, errors: FieldErrors) =>
        show(renderSetup(view, account, values, errors, keyGiven), status);
      const toErrors = (codes: (keyof typeof SETUP_MESSAGES)[]): FieldErrors => {
        const errors: FieldErrors = {};
        for (const c of codes) errors[setupField(c)] ??= SETUP_MESSAGES[c];
        return errors;
      };
      const parsed = parseSetup(body, true);
      if (!parsed.ok) return again(400, toErrors(parsed.errors));
      const check = await checkKey(deps.validateKey, parsed.value.key, timeoutMs);
      if (check !== "ok") return again(check === "monid" ? 503 : 400, toErrors([check]));
      const saved = await saveMonidKey({
        creatorId: account.id,
        monidApiKey: parsed.value.key,
        xHandle: parsed.value.xHandle,
        igHandle: parsed.value.igHandle,
      });
      if (!saved.ok) {
        if (saved.error === "gone") return show(renderSignIn(view), 401, [clearedSessionCookie()]);
        return again(409, toErrors(["key_taken"]));
      }
      return issue(saved.creatorId);
    }

    if (step === "allow" && account.hasKey) return issue(account.id);

    // Unknown step, or Allow before the key is saved: show the right screen again.
    return next(account);
  }

  return { GET: handleGet, POST: handlePost };
}
