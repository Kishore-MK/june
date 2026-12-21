/**
 * POST handlers for /auth/sign-up, /auth/sign-in, /auth/sign-out and /auth/setup.
 * Plain HTML form posts: same-origin check, 303 redirects with `?error=<code>`, and never an echo
 * of the password or a (legacy) Monid key.
 */
import {
  allowSignIn,
  allowSignUp,
  createAccount,
  loadAccount,
  saveMonidKey,
  saveSetup,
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
import { checkKey, parseHandles, parseLegacyKey, type ValidateKey } from "@/auth/setup";
import { isSameOrigin, redirectTo } from "@/site/dashboard/session";
import { FIELD, hasAnswers, parseOnboardingForm } from "@/site/onboarding/schema";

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

/** The form values echoed back on an error, so nobody types their answers twice. Never the key. */
function echo(body: URLSearchParams): Record<string, string | undefined> {
  return {
    form: "1",
    x: (body.get("x_handle") ?? "").slice(0, 31),
    ig: (body.get("ig_handle") ?? "").slice(0, 31),
    fresh: body.get(FIELD.startingFresh) === "on" ? "1" : undefined,
    topics: (body.get(FIELD.topics) ?? "").slice(0, 200),
    audience: (body.get(FIELD.audience) ?? "").slice(0, 160),
    goal: (body.get(FIELD.goal) ?? "").slice(0, 16),
    cx: (body.get(FIELD.cadenceX) ?? "").slice(0, 2),
    ci: (body.get(FIELD.cadenceIg) ?? "").slice(0, 2),
    tone: body.getAll(FIELD.tone).slice(0, 8).join(",").slice(0, 120),
    main: (body.get(FIELD.mainPlatform) ?? "").slice(0, 16),
  };
}

/**
 * Finish setup and Settings: handles (or "starting fresh") + onboarding answers. No Monid key.
 * `from=settings` sends the creator back to Settings; anything else goes to the dashboard.
 * `step=legacy` (Settings only) takes an old Monid key and runs the legacy claim, so accounts made
 * before June had passwords keep their history.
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

    const fromSettings = body.get("from") === "settings";
    const page = fromSettings ? "/dashboard/settings" : "/dashboard";

    if (body.get("step") === "legacy") {
      const back = (error: string) => redirectTo(withQuery("/dashboard/settings", { error }));
      const parsed = parseLegacyKey(body);
      if (!parsed.ok) return back(parsed.error);
      if (!allowSignIn(clientIp(req), `setup:${creatorId}`)) return back("slow");
      const check = await checkKey(deps.validateKey, parsed.key, timeoutMs);
      if (check !== "ok") return back(check);
      const saved = await saveMonidKey({
        creatorId,
        monidApiKey: parsed.key,
        xHandle: account.xHandle,
        igHandle: account.igHandle,
      });
      if (!saved.ok) return saved.error === "gone" ? redirectTo("/signin") : back("key_taken");
      return redirectTo(`/dashboard/settings?done=${saved.claimed ? "moved" : "saved"}`);
    }

    const back = (error: string) => redirectTo(withQuery(page, { error, ...echo(body) }));
    const handles = parseHandles(body);
    if (!handles.ok) return back(handles.errors[0] ?? "expired");
    const answers = parseOnboardingForm(body);
    if (!answers.ok) return back(answers.errors[0] ?? "expired");
    const startingFresh = handles.value.startingFresh;
    // Answers are optional hints. Finish setup shows them only to a creator starting fresh (the
    // hidden fields still post their defaults), so keep them only then or from Settings.
    const shown = fromSettings || startingFresh;
    const onboarding =
      shown && (hasAnswers(answers.value) || startingFresh)
        ? { ...answers.value, startingFresh }
        : null;
    await saveSetup(creatorId, {
      xHandle: handles.value.xHandle,
      igHandle: handles.value.igHandle,
      onboarding,
    });
    // Step 3 of Finish setup: connect Monid (the dashboard shows it, skippable).
    return redirectTo(fromSettings ? `${page}?done=saved` : "/dashboard?setup=monid");
  };
}
