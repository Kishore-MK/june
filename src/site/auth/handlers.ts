/**
 * POST handlers for /auth/sign-up, /auth/sign-in, /auth/sign-out and /auth/setup.
 * Plain HTML form posts: same-origin check, 303 redirects with `?error=<code>`, and never an echo
 * of the password or the Monid key.
 */
import {
  allowSignIn,
  allowSignUp,
  createAccount,
  loadAccount,
  saveHandles,
  saveMonidKey,
  verifyLogin,
} from "@/auth/accounts";
import { clientIp, readParams } from "@/auth/http";
import { checkPassword, parseName, parseUsername } from "@/auth/password";
import {
  clearedSessionCookie,
  createSession,
  revokeSession,
  sessionCookie,
  sessionFromRequest,
  sessionToken,
} from "@/auth/sessions";
import { checkKey, parseSetup, type ValidateKey } from "@/auth/setup";
import { isSameOrigin, redirectTo } from "@/site/dashboard/session";

const MAX_BODY = 4 * 1024;

function withQuery(path: string, params: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

export async function signUp(req: Request): Promise<Response> {
  if (!isSameOrigin(req)) return redirectTo("/signup?error=expired");
  const body = await readParams(req, MAX_BODY).catch(() => null);
  if (!body) return redirectTo("/signup?error=expired");
  const name = parseName(body.get("name") ?? "");
  const username = parseUsername(body.get("username") ?? "");
  // Keep what they typed (never the password) so they don't start over.
  const back = (error: string) =>
    redirectTo(
      withQuery("/signup", {
        error,
        name: (body.get("name") ?? "").slice(0, 60),
        username: (body.get("username") ?? "").slice(0, 24),
      }),
    );
  if (!name.ok) return back("name");
  if (!username.ok) return back("username");
  const password = checkPassword(body.get("password") ?? "", {
    username: username.value,
    name: name.value,
  });
  if (!password.ok) return back(password.code);
  if (!allowSignUp(clientIp(req))) return back("slow");
  const made = await createAccount({
    name: name.value,
    username: username.value,
    password: password.value,
  });
  if (!made.ok) return back("taken");
  return redirectTo("/dashboard", sessionCookie(await createSession(made.id)));
}

export async function signIn(req: Request): Promise<Response> {
  if (!isSameOrigin(req)) return redirectTo("/signin?error=expired");
  const body = await readParams(req, MAX_BODY).catch(() => null);
  if (!body) return redirectTo("/signin?error=expired");
  const rawUser = body.get("username") ?? "";
  const username = parseUsername(rawUser);
  const password = body.get("password") ?? "";
  const back = (error: string) =>
    redirectTo(withQuery("/signin", { error, username: rawUser.slice(0, 24) }));
  if (!allowSignIn(clientIp(req), username.ok ? username.value : "?")) return back("slow");
  if (!username.ok || !password || password.length > 1024) return back("wrong");
  const creatorId = await verifyLogin(username.value, password);
  if (!creatorId) return back("wrong");
  return redirectTo("/dashboard", sessionCookie(await createSession(creatorId)));
}

export async function signOut(req: Request): Promise<Response> {
  if (!isSameOrigin(req)) return redirectTo("/dashboard");
  await revokeSession(sessionToken(req));
  return redirectTo("/signin?done=signed-out", clearedSessionCookie());
}

/**
 * Finish setup (key required) and settings (key optional: blank keeps the current one).
 * `from=settings` sends the creator back to settings; anything else goes to the dashboard.
 */
export function createSetupHandler(deps: { validateKey: ValidateKey; timeoutMs?: number }) {
  const timeoutMs = deps.timeoutMs ?? 8000;
  return async function setup(req: Request): Promise<Response> {
    if (!isSameOrigin(req)) return redirectTo("/dashboard");
    const creatorId = await sessionFromRequest(req);
    if (!creatorId) return redirectTo("/signin");
    const account = await loadAccount(creatorId);
    if (!account) return redirectTo("/signin");
    const body = await readParams(req, MAX_BODY).catch(() => null);
    if (!body) return redirectTo("/dashboard?error=expired");

    const fromSettings = body.get("from") === "settings" && account.hasKey;
    const page = fromSettings ? "/dashboard/settings" : "/dashboard";
    const back = (error: string) =>
      redirectTo(
        withQuery(page, {
          error,
          x: (body.get("x_handle") ?? "").slice(0, 31),
          ig: (body.get("ig_handle") ?? "").slice(0, 31),
        }),
      );

    const parsed = parseSetup(body, !fromSettings);
    if (!parsed.ok) return back(parsed.errors[0] ?? "expired");
    const { key, xHandle, igHandle } = parsed.value;

    if (!key) {
      await saveHandles(creatorId, { xHandle, igHandle });
      return redirectTo(`${page}?done=saved`);
    }
    if (!allowSignIn(clientIp(req), `setup:${creatorId}`)) return back("slow");
    const check = await checkKey(deps.validateKey, key, timeoutMs);
    if (check !== "ok") return back(check);
    const saved = await saveMonidKey({ creatorId, monidApiKey: key, xHandle, igHandle });
    if (!saved.ok) return saved.error === "gone" ? redirectTo("/signin") : back("key_taken");
    return redirectTo(fromSettings ? `${page}?done=saved` : "/dashboard?done=ready");
  };
}
