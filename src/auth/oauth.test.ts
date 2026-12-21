import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, schema } from "@/db/client";
import { GET as asMetadataGET } from "../../app/.well-known/oauth-authorization-server/route";
import { GET as prmMcpGET } from "../../app/.well-known/oauth-protected-resource/mcp/route";
import { GET as prmGET } from "../../app/.well-known/oauth-protected-resource/route";
import { signInLimits } from "./accounts";
import { baseUrl } from "./config";
import { keyLookup, sha256Hex } from "./crypto";
import { creatorIdFrom, loadCreator, withJuneAuth } from "./index";
import { authorizeLimiter } from "./rate-limit";
import { readSession } from "./sessions";
import {
  CLAUDE_CALLBACK,
  cleanup,
  fakeKey,
  getTokens,
  newUsername,
  openAuthorize,
  pkce,
  postStep,
  readStep,
  register,
  registerClientId,
  signIn,
  signUpOnAuthorize,
  submitForm,
  TEST_PASSWORD,
  token,
} from "./test-helpers";

// validateMonidKey belongs to the monid workstream; here it is a fake that never calls Monid.
const validate = vi.hoisted(() =>
  vi.fn(async (key: string) =>
    key.includes("bad") ? { ok: false as const, reason: "Unknown key" } : { ok: true as const },
  ),
);
vi.mock("@/monid", () => ({ validateMonidKey: validate }));

/** A stand-in MCP handler that echoes the auth info withJuneAuth attached. */
const echo = (devAuth = false) =>
  withJuneAuth(
    async (req) =>
      Response.json({
        creatorId: req.auth ? creatorIdFrom(req.auth) : null,
        clientId: req.auth?.clientId,
      }),
    { devAuth },
  );

function mcpRequest(headers: Record<string, string> = {}) {
  return new Request(`${baseUrl()}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
}

const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

beforeEach(() => {
  authorizeLimiter.reset();
  signInLimits.reset();
  validate.mockClear();
});

afterAll(async () => {
  await cleanup();
  await db().$client.end();
});

describe("discovery", () => {
  it("serves RFC 8414 metadata with PKCE S256, CIMD and public clients", async () => {
    const res = asMetadataGET();
    const m = (await res.json()) as Record<string, unknown>;
    expect(m.issuer).toBe(baseUrl());
    expect(m.authorization_endpoint).toBe(`${baseUrl()}/authorize`);
    expect(m.token_endpoint).toBe(`${baseUrl()}/oauth/token`);
    expect(m.registration_endpoint).toBe(`${baseUrl()}/oauth/register`);
    expect(m.code_challenge_methods_supported).toEqual(["S256"]);
    expect(m.token_endpoint_auth_methods_supported).toEqual(["none"]);
    expect(m.client_id_metadata_document_supported).toBe(true);
    expect(m.grant_types_supported).toEqual(["authorization_code", "refresh_token"]);
    expect(m.response_types_supported).toEqual(["code"]);
    expect(m.authorization_response_iss_parameter_supported).toBe(true);
  });

  it("serves RFC 9728 metadata at the root and the /mcp path", async () => {
    for (const get of [prmGET, prmMcpGET]) {
      const res = get(new Request(`${baseUrl()}/.well-known/oauth-protected-resource`));
      expect(await res.json()).toEqual({
        resource: `${baseUrl()}/mcp`,
        authorization_servers: [baseUrl()],
      });
      expect(res.headers.get("access-control-allow-origin")).toBe("*");
    }
  });
});

describe("dynamic client registration", () => {
  it("registers a public client for Claude's callback", async () => {
    const { res, body } = await register([CLAUDE_CALLBACK], {
      token_endpoint_auth_method: "client_secret_basic",
    });
    expect(res.status).toBe(201);
    expect(body.client_id).toMatch(/^dcr_/);
    expect(body.redirect_uris).toEqual([CLAUDE_CALLBACK]);
    expect(body.token_endpoint_auth_method).toBe("none");
    expect(body.grant_types).toEqual(["authorization_code", "refresh_token"]);
  });

  it("refuses non-https, non-loopback and fragment redirect URIs", async () => {
    for (const uri of ["http://evil.example/cb", "https://claude.ai/cb#x", "javascript:alert(1)"]) {
      const { res, body } = await register([uri]);
      expect(res.status).toBe(400);
      expect(body.error).toBe("invalid_redirect_uri");
    }
  });

  it("refuses a registration without authorization_code", async () => {
    const { res, body } = await register([CLAUDE_CALLBACK], {
      grant_types: ["client_credentials"],
    });
    expect(res.status).toBe(400);
    expect(body.error).toBe("invalid_client_metadata");
  });
});

describe("GET /authorize", () => {
  it("renders the sign-in screen with CSRF binding and strict headers", async () => {
    const clientId = await registerClientId();
    const { challenge } = pkce();
    const page = await openAuthorize({
      response_type: "code",
      client_id: clientId,
      redirect_uri: CLAUDE_CALLBACK,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "abc",
    });
    expect(page.res.status).toBe(200);
    expect(page.html).toContain("<h1>Sign in to June</h1>");
    expect(page.html).toContain("Sign in to connect June to Claude.");
    expect(page.html).toContain('name="username"');
    expect(page.html).toContain('type="password"');
    expect(page.html).toContain('value="view_signup">Create an account</button>');
    expect(page.html).not.toContain("monid_key"); // the key is a setting, not the login
    expect(page.html).toContain("claude.ai");
    expect(page.html).not.toContain("<script");
    expect(page.tx).toBeTruthy();
    const setCookie = page.res.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Lax/);
    const csp = page.res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("form-action 'self' https://claude.ai");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(page.res.headers.get("cache-control")).toBe("no-store");
  });

  it("shows a page, not a redirect, for an unknown client or unregistered redirect_uri", async () => {
    const { challenge } = pkce();
    const base = {
      response_type: "code",
      code_challenge: challenge,
      code_challenge_method: "S256",
    };
    const unknown = await openAuthorize({
      ...base,
      client_id: "dcr_nope",
      redirect_uri: CLAUDE_CALLBACK,
    });
    expect(unknown.res.status).toBe(400);
    expect(unknown.res.headers.get("location")).toBeNull();

    const clientId = await registerClientId();
    const wrong = await openAuthorize({
      ...base,
      client_id: clientId,
      redirect_uri: "https://claude.ai/api/mcp/auth_callback/evil",
    });
    expect(wrong.res.status).toBe(400);
    expect(wrong.res.headers.get("location")).toBeNull();
  });

  it("redirects protocol errors back to the client with state and iss", async () => {
    const clientId = await registerClientId();
    const { challenge } = pkce();
    const ok = {
      response_type: "code",
      client_id: clientId,
      redirect_uri: CLAUDE_CALLBACK,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "s1",
    };
    const cases: [Record<string, string | undefined>, string][] = [
      [{ code_challenge: undefined }, "invalid_request"],
      [{ code_challenge_method: "plain" }, "invalid_request"],
      [{ response_type: "token" }, "unsupported_response_type"],
      [{ resource: "https://other.example/mcp" }, "invalid_target"],
    ];
    for (const [patch, error] of cases) {
      const { res } = await openAuthorize({ ...ok, ...patch });
      expect(res.status).toBe(302);
      const loc = new URL(res.headers.get("location") ?? "");
      expect(`${loc.origin}${loc.pathname}`).toBe(CLAUDE_CALLBACK);
      expect(loc.searchParams.get("error")).toBe(error);
      expect(loc.searchParams.get("state")).toBe("s1");
      expect(loc.searchParams.get("iss")).toBe(baseUrl());
    }
  });
});

describe("POST /authorize", () => {
  async function page() {
    const clientId = await registerClientId();
    const { challenge } = pkce();
    const p = await openAuthorize({
      response_type: "code",
      client_id: clientId,
      redirect_uri: CLAUDE_CALLBACK,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "st",
    });
    return { ...p, tx: p.tx ?? "", clientId };
  }

  it("redirects with code, state and iss, and stores the key only encrypted", async () => {
    const clientId = await registerClientId();
    const key = fakeKey();
    const { url } = await signIn({ clientId, key, x: "@Some_One", state: "xyz" });
    expect(`${url.origin}${url.pathname}`).toBe(CLAUDE_CALLBACK);
    expect(url.searchParams.get("code")).toMatch(/^jac_/);
    expect(url.searchParams.get("state")).toBe("xyz");
    expect(url.searchParams.get("iss")).toBe(baseUrl());
    expect(validate).toHaveBeenCalledWith(key);

    const [row] = await db()
      .select()
      .from(schema.creators)
      .where(eq(schema.creators.monidKeyLookup, keyLookup(key)));
    expect(row?.xHandle).toBe("some_one");
    expect(row?.igHandle).toBeNull();
    expect(row?.monidKeyHint).toBe(key.slice(-4));
    expect(row?.monidKeyEnc?.startsWith("v1:")).toBe(true);
    expect(row?.monidKeyEnc).not.toContain(key);
    const [code] = await db()
      .select()
      .from(schema.oauthCodes)
      .where(eq(schema.oauthCodes.codeHash, sha256Hex(url.searchParams.get("code") ?? "")));
    expect(code?.creatorId).toBe(row?.id);
  });

  it("needs at least one handle and shows friendly inline errors", async () => {
    const p = await page();
    const key = fakeKey();
    const res = await submitForm({ tx: p.tx, cookie: p.cookie, key });
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain("Add your X or Instagram handle (at least one).");
    expect(html).not.toContain(key); // the key is never echoed back
    expect(validate).not.toHaveBeenCalled();

    const bad = await submitForm({ tx: p.tx, cookie: p.cookie, key, x: "not a handle!" });
    expect(await bad.text()).toContain("Use letters, numbers, dots or underscores");
  });

  it("explains a rejected key and stores nothing", async () => {
    const p = await page();
    const key = fakeKey("bad_monid");
    const res = await submitForm({ tx: p.tx, cookie: p.cookie, key, ig: "cafe.daily" });
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain("Monid didn&#39;t accept this key");
    expect(html).not.toContain(key);
    const rows = await db()
      .select()
      .from(schema.creators)
      .where(eq(schema.creators.monidKeyLookup, keyLookup(key)));
    expect(rows).toHaveLength(0);
  });

  it("answers kindly when Monid cannot be reached", async () => {
    validate.mockRejectedValueOnce(new Error("network down"));
    const p = await page();
    const res = await submitForm({ tx: p.tx, cookie: p.cookie, key: fakeKey(), x: "june" });
    expect(res.status).toBe(503);
    expect(await res.text()).toContain("We couldn&#39;t reach Monid just now");
  });

  it("refuses a tampered form, a missing cookie and another browser's cookie", async () => {
    const p = await page();
    const key = fakeKey();
    const [payload, mac] = p.tx.split(".");
    const forged = JSON.parse(Buffer.from(payload ?? "", "base64url").toString());
    forged.r = "https://evil.example/cb";
    const tampered = `${Buffer.from(JSON.stringify(forged)).toString("base64url")}.${mac}`;
    for (const attempt of [
      { tx: tampered, cookie: p.cookie },
      { tx: p.tx, cookie: undefined },
      { tx: p.tx, cookie: "june_authz=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" },
    ]) {
      const res = await submitForm({ ...attempt, key, x: "june" });
      expect(res.status).toBe(400);
      expect(res.headers.get("location")).toBeNull();
      expect(await res.text()).toContain("This sign-in page expired");
    }
    expect(validate).not.toHaveBeenCalled();
  });

  it("rate-limits sign-in attempts per IP", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const res = await postStep({ tx: "x", step: "signin", ip: "203.0.113.9" });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 400)).toBe(true);
    expect(statuses[10]).toBe(429);
    const other = await postStep({ tx: "x", step: "signin", ip: "203.0.113.10" });
    expect(other.status).toBe(400);
    // Switching screens is not a credential check and is never throttled.
    const view = await postStep({ tx: "x", step: "view_signup", ip: "203.0.113.9" });
    expect(view.status).toBe(400);
  });

  it("refuses a Monid key that is already on another June account", async () => {
    const key = fakeKey();
    const first = await page();
    expect(
      (await submitForm({ tx: first.tx, cookie: first.cookie, key, x: "first_x" })).status,
    ).toBe(303);
    const second = await page();
    const res = await submitForm({ tx: second.tx, cookie: second.cookie, key, ig: "other" });
    expect(res.status).toBe(409);
    const html = await res.text();
    expect(html).toContain("This Monid key is already on another June account.");
    expect(html).not.toContain(key);
    const rows = await db()
      .select()
      .from(schema.creators)
      .where(eq(schema.creators.monidKeyLookup, keyLookup(key)));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.xHandle).toBe("first_x");
  });
});

describe("/authorize with June accounts", () => {
  async function page(cookie?: string) {
    const clientId = await registerClientId();
    const { challenge, verifier } = pkce();
    const p = await openAuthorize(
      {
        response_type: "code",
        client_id: clientId,
        redirect_uri: CLAUDE_CALLBACK,
        code_challenge: challenge,
        code_challenge_method: "S256",
        state: "st",
      },
      cookie,
    );
    return { ...p, tx: p.tx ?? "", authz: p.cookie ?? "", clientId, verifier };
  }

  const codeOwner = async (res: Response) => {
    const code = new URL(res.headers.get("location") ?? "").searchParams.get("code") ?? "";
    const [row] = await db()
      .select()
      .from(schema.oauthCodes)
      .where(eq(schema.oauthCodes.codeHash, sha256Hex(code)));
    return row?.creatorId;
  };

  it("new creator: create account, add the key, get a code", async () => {
    const p = await page();
    const toSignUp = await postStep({ tx: p.tx, cookie: p.authz, step: "view_signup" });
    const signUpScreen = await readStep(toSignUp);
    expect(signUpScreen.html).toContain("<h1>Create your June account</h1>");
    expect(signUpScreen.html).toContain("At least 15 characters");

    const up = await signUpOnAuthorize({ tx: signUpScreen.tx ?? "", cookie: p.authz, name: "Mia" });
    expect(up.res.status).toBe(200);
    expect(up.session).toBeTruthy();
    const setCookie = up.res.headers.getSetCookie().find((c) => c.startsWith("june_dash=")) ?? "";
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).not.toContain(TEST_PASSWORD);
    // No key yet: the key + handles step, and Allow does not skip it.
    expect(up.html).toContain("<h1>One last step</h1>");
    expect(up.html).toContain("Hi Mia.");
    const cookie = `${p.authz}; ${up.session}`;
    const early = await postStep({ tx: up.tx ?? "", cookie, step: "allow" });
    expect(early.status).toBe(200);
    expect(early.headers.get("location")).toBeNull();

    const key = fakeKey();
    const done = await submitForm({
      tx: up.tx ?? "",
      cookie: p.authz,
      session: up.session,
      key,
      x: "mia",
    });
    expect(done.status).toBe(303);
    const owner = await codeOwner(done);
    expect(owner).toBe(await readSession(up.session?.split("=")[1]));
  });

  it("signed-in creator: Continue as name, Allow issues a code for that account", async () => {
    const first = await page();
    const username = newUsername();
    const up = await signUpOnAuthorize({
      tx: first.tx,
      cookie: first.authz,
      username,
      name: "Ravi",
    });
    await submitForm({
      tx: up.tx ?? "",
      cookie: first.authz,
      session: up.session,
      key: fakeKey(),
      x: "ravi",
    });

    const again = await page(up.session);
    expect(again.html).toContain("Continue as Ravi");
    expect(again.html).toContain(`@${username}`);
    expect(again.html).toContain("Sign in as someone else");
    const res = await postStep({
      tx: again.tx,
      cookie: `${again.authz}; ${up.session}`,
      step: "allow",
    });
    expect(res.status).toBe(303);
    expect(await codeOwner(res)).toBe(await readSession(up.session?.split("=")[1]));
    const t = await token({
      grant_type: "authorization_code",
      code: new URL(res.headers.get("location") ?? "").searchParams.get("code") ?? "",
      client_id: again.clientId,
      redirect_uri: CLAUDE_CALLBACK,
      code_verifier: again.verifier,
      resource: `${baseUrl()}/mcp`,
    });
    expect(t.res.status).toBe(200);
  });

  it("signs in on the page: wrong password is generic, the right one continues", async () => {
    const first = await page();
    const username = newUsername();
    const up = await signUpOnAuthorize({ tx: first.tx, cookie: first.authz, username });
    await submitForm({
      tx: up.tx ?? "",
      cookie: first.authz,
      session: up.session,
      key: fakeKey(),
      ig: "cafe",
    });

    const p = await page();
    const wrong = await postStep({
      tx: p.tx,
      cookie: p.authz,
      step: "signin",
      fields: { username, password: "not the right password" },
    });
    expect(wrong.status).toBe(400);
    const wrongHtml = await wrong.text();
    expect(wrongHtml).toContain("Wrong username or password.");
    expect(wrongHtml).not.toContain("not the right password");
    const nobody = await postStep({
      tx: p.tx,
      cookie: p.authz,
      step: "signin",
      fields: { username: newUsername(), password: TEST_PASSWORD },
    });
    expect(await nobody.text()).toContain("Wrong username or password.");

    const ok = await postStep({
      tx: p.tx,
      cookie: p.authz,
      step: "signin",
      fields: { username: username.toUpperCase(), password: TEST_PASSWORD },
    });
    expect(ok.status).toBe(200);
    const screen = await readStep(ok);
    expect(screen.session).toBeTruthy();
    expect(screen.html).toContain("Continue as Test Creator");
    const allow = await postStep({
      tx: screen.tx ?? "",
      cookie: `${p.authz}; ${screen.session}`,
      step: "allow",
    });
    expect(allow.status).toBe(303);
  });

  it("rate-limits password guesses for one username", async () => {
    const p = await page();
    const username = newUsername();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await postStep({
        tx: p.tx,
        cookie: p.authz,
        step: "signin",
        ip: `192.0.2.${i + 1}`,
        fields: { username, password: `guess number ${i} for you` },
      });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 5).every((s) => s === 400)).toBe(true);
    expect(statuses[5]).toBe(429);
  });

  it("Not you? signs this browser out and shows the sign-in form", async () => {
    const first = await page();
    const up = await signUpOnAuthorize({ tx: first.tx, cookie: first.authz });
    const token = up.session?.split("=")[1];
    expect(await readSession(token)).toBeTruthy();
    const res = await postStep({
      tx: up.tx ?? "",
      cookie: `${first.authz}; ${up.session}`,
      step: "switch",
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("<h1>Sign in to June</h1>");
    expect(res.headers.getSetCookie().some((c) => c.startsWith("june_dash=;"))).toBe(true);
    expect(await readSession(token)).toBeNull();
  });

  it("refuses a taken username on the sign-up step", async () => {
    const p = await page();
    const username = newUsername();
    await signUpOnAuthorize({ tx: p.tx, cookie: p.authz, username });
    const again = await signUpOnAuthorize({ tx: p.tx, cookie: p.authz, username });
    expect(again.res.status).toBe(400);
    expect(again.html).toContain("That username is taken.");
    expect(again.session).toBeUndefined();
  });
});

describe("POST /oauth/token", () => {
  it("runs the full code flow with PKCE and lets the token into /mcp", async () => {
    const clientId = await registerClientId();
    const key = fakeKey();
    const s = await signIn({ clientId, key, x: "june_fan" });
    const { res, body } = await token({
      grant_type: "authorization_code",
      code: s.code,
      client_id: clientId,
      redirect_uri: CLAUDE_CALLBACK,
      code_verifier: s.verifier,
      resource: `${baseUrl()}/mcp`,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(body.token_type).toBe("Bearer");
    expect(body.expires_in).toBe(3600);
    expect(body.access_token).toMatch(/^jat_/);
    expect(body.refresh_token).toMatch(/^jrt_/);

    const stored = await db()
      .select()
      .from(schema.oauthTokens)
      .where(eq(schema.oauthTokens.tokenHash, sha256Hex(body.access_token as string)));
    expect(stored).toHaveLength(1);

    const mcp = await echo()(mcpRequest(bearer(body.access_token as string)));
    expect(mcp.status).toBe(200);
    const auth = (await mcp.json()) as { creatorId: string; clientId: string };
    expect(auth.clientId).toBe(clientId);

    const creator = await loadCreator(auth.creatorId);
    expect(creator).toEqual({
      id: auth.creatorId,
      xHandle: "june_fan",
      igHandle: null,
      monidApiKey: key,
    });
  });

  it("rejects a wrong verifier, and the code is burned afterwards", async () => {
    const clientId = await registerClientId();
    const s = await signIn({ clientId, key: fakeKey(), x: "june" });
    const base = {
      grant_type: "authorization_code",
      code: s.code,
      client_id: clientId,
      redirect_uri: CLAUDE_CALLBACK,
    };
    const wrong = await token({ ...base, code_verifier: pkce().verifier });
    expect(wrong.res.status).toBe(400);
    expect(wrong.body.error).toBe("invalid_grant");
    const right = await token({ ...base, code_verifier: s.verifier });
    expect(right.body.error).toBe("invalid_grant");
  });

  it("rejects a reused code and revokes the tokens it issued", async () => {
    const clientId = await registerClientId();
    const s = await signIn({ clientId, key: fakeKey(), x: "june" });
    const params = {
      grant_type: "authorization_code",
      code: s.code,
      client_id: clientId,
      redirect_uri: CLAUDE_CALLBACK,
      code_verifier: s.verifier,
    };
    const first = await token(params);
    expect(first.res.status).toBe(200);
    const again = await token(params);
    expect(again.res.status).toBe(400);
    expect(again.body.error).toBe("invalid_grant");
    const mcp = await echo()(mcpRequest(bearer(first.body.access_token as string)));
    expect(mcp.status).toBe(401);
  });

  it("rejects a wrong redirect_uri, client_id or resource", async () => {
    const clientId = await registerClientId();
    const cases: [Record<string, string>, string][] = [
      [{ redirect_uri: "https://claude.ai/other" }, "invalid_grant"],
      [{ client_id: "dcr_someone_else" }, "invalid_grant"],
      [{ resource: "https://other.example/mcp" }, "invalid_target"],
    ];
    for (const [patch, error] of cases) {
      const s = await signIn({ clientId, key: fakeKey(), x: "june" });
      const { res, body } = await token({
        grant_type: "authorization_code",
        code: s.code,
        client_id: clientId,
        redirect_uri: CLAUDE_CALLBACK,
        code_verifier: s.verifier,
        ...patch,
      });
      expect(res.status).toBe(400);
      expect(body.error).toBe(error);
    }
  });

  it("rejects an expired code", async () => {
    const clientId = await registerClientId();
    const s = await signIn({ clientId, key: fakeKey(), x: "june" });
    await db()
      .update(schema.oauthCodes)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.oauthCodes.codeHash, sha256Hex(s.code)));
    const { body } = await token({
      grant_type: "authorization_code",
      code: s.code,
      client_id: clientId,
      redirect_uri: CLAUDE_CALLBACK,
      code_verifier: s.verifier,
    });
    expect(body.error).toBe("invalid_grant");
  });

  it("rotates refresh tokens: the old one fails after use", async () => {
    const clientId = await registerClientId();
    const first = await getTokens({ clientId, key: fakeKey(), x: "june" });
    const r1 = await token({
      grant_type: "refresh_token",
      refresh_token: first.refresh_token,
      client_id: clientId,
    });
    expect(r1.res.status).toBe(200);
    expect(r1.body.refresh_token).not.toBe(first.refresh_token);
    expect(r1.body.access_token).not.toBe(first.access_token);

    const replay = await token({
      grant_type: "refresh_token",
      refresh_token: first.refresh_token,
      client_id: clientId,
    });
    expect(replay.res.status).toBe(400);
    expect(replay.body.error).toBe("invalid_grant");

    const r2 = await token({
      grant_type: "refresh_token",
      refresh_token: r1.body.refresh_token as string,
      client_id: clientId,
    });
    expect(r2.res.status).toBe(200);
    const mcp = await echo()(mcpRequest(bearer(r2.body.access_token as string)));
    expect(mcp.status).toBe(200);
  });

  it("treats a late replay of a rotated refresh token as theft and revokes the session", async () => {
    const clientId = await registerClientId();
    const first = await getTokens({ clientId, key: fakeKey(), x: "june" });
    const r1 = await token({
      grant_type: "refresh_token",
      refresh_token: first.refresh_token,
      client_id: clientId,
    });
    // Pretend the rotation happened two minutes ago (outside the race grace window).
    await db()
      .update(schema.oauthTokens)
      .set({ revokedAt: new Date(Date.now() - 120_000) })
      .where(eq(schema.oauthTokens.tokenHash, sha256Hex(first.refresh_token)));
    const replay = await token({
      grant_type: "refresh_token",
      refresh_token: first.refresh_token,
      client_id: clientId,
    });
    expect(replay.body.error).toBe("invalid_grant");
    const mcp = await echo()(mcpRequest(bearer(r1.body.access_token as string)));
    expect(mcp.status).toBe(401);
  });

  it("does not let another client use (or burn) a refresh token", async () => {
    const clientId = await registerClientId();
    const first = await getTokens({ clientId, key: fakeKey(), x: "june" });
    const other = await token({
      grant_type: "refresh_token",
      refresh_token: first.refresh_token,
      client_id: "dcr_x",
    });
    expect(other.body.error).toBe("invalid_grant");
    const mine = await token({
      grant_type: "refresh_token",
      refresh_token: first.refresh_token,
      client_id: clientId,
    });
    expect(mine.res.status).toBe(200);
  });

  it("answers unsupported grants and malformed requests with RFC 6749 errors", async () => {
    expect((await token({ grant_type: "client_credentials" })).body.error).toBe(
      "unsupported_grant_type",
    );
    expect((await token({})).body.error).toBe("invalid_request");
    expect((await token({ grant_type: "authorization_code" })).body.error).toBe("invalid_request");
  });
});

describe("withJuneAuth", () => {
  const challenge = `resource_metadata="${baseUrl()}/.well-known/oauth-protected-resource"`;

  it("answers 401 with an RFC 9728 challenge when the token is missing", async () => {
    const res = await echo()(mcpRequest());
    expect(res.status).toBe(401);
    const header = res.headers.get("www-authenticate") ?? "";
    expect(header.startsWith("Bearer ")).toBe(true);
    expect(header).toContain(challenge);
  });

  it("answers 401 for unknown, expired and revoked tokens", async () => {
    const clientId = await registerClientId();
    const a = await getTokens({ clientId, key: fakeKey(), x: "june" });
    const b = await getTokens({ clientId, key: fakeKey(), x: "june" });
    await db()
      .update(schema.oauthTokens)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.oauthTokens.tokenHash, sha256Hex(a.access_token)));
    await db()
      .update(schema.oauthTokens)
      .set({ revokedAt: new Date() })
      .where(eq(schema.oauthTokens.tokenHash, sha256Hex(b.access_token)));
    for (const t of ["jat_unknown", a.access_token, b.access_token, b.refresh_token]) {
      const res = await echo()(mcpRequest(bearer(t)));
      expect(res.status).toBe(401);
      const header = res.headers.get("www-authenticate") ?? "";
      expect(header).toContain('error="invalid_token"');
      expect(header).toContain(challenge);
    }
  });

  it("accepts x-june-dev-creator only when the dev bypass is on", async () => {
    const id = "6f1c1e9e-6a55-4c4e-9a4e-0d0a5d1f2b3c";
    const on = await echo(true)(mcpRequest({ "x-june-dev-creator": id }));
    expect(on.status).toBe(200);
    expect(((await on.json()) as { creatorId: string }).creatorId).toBe(id);

    const off = await echo(false)(mcpRequest({ "x-june-dev-creator": id }));
    expect(off.status).toBe(401);

    const bad = await echo(true)(mcpRequest({ "x-june-dev-creator": "not-a-uuid" }));
    expect(bad.status).toBe(401);
  });
});
