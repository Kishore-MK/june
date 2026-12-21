/**
 * June's MCP-client connections, with mocked OAuth servers (no real sign-ins possible in tests).
 * Fake tokens only.
 */
import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { loadCreator } from "@/auth";
import { encryptSecret } from "@/auth/crypto";
import { connections, connectStates, creators, mcpClients } from "@/db/schema";
import { cleanupCreators, closeDb, hasDb, makeCreator, testDb } from "@/mcp/__fixtures__/harness";
import {
  type ConnectedToolResult,
  callConnectedTool,
  connectPath,
  isConnected,
  listConnections,
  NotConnectedError,
  setConnectDeps,
} from "./index";
import {
  clientMetadata,
  finishConnect,
  labelFromIdToken,
  safeReturnTo,
  startConnect,
} from "./oauth";

const BASE = "https://june.test";
const AS = "https://auth.example";

function idToken(claims: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "none" })}.${b64(claims)}.sig`;
}

/** A fake MCP server + authorization server. `cimd` switches CIMD support on. */
function fakeOAuth(opts: { cimd?: boolean; refreshOk?: boolean } = {}) {
  const calls: { url: string; body: string }[] = [];
  const f = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const body = typeof init?.body === "string" ? init.body : String(init?.body ?? "");
    calls.push({ url, body });
    const json = (v: unknown, status = 200) =>
      new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
    if (url.includes("oauth-protected-resource")) {
      const resource = url.includes("higgsfield")
        ? "https://mcp.higgsfield.ai/mcp"
        : "https://mcp.monid.ai/v1";
      return json({ resource, authorization_servers: [AS] });
    }
    if (url.startsWith(`${AS}/.well-known/`)) {
      return json({
        issuer: AS,
        authorization_endpoint: `${AS}/authorize`,
        token_endpoint: `${AS}/token`,
        registration_endpoint: `${AS}/register`,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none"],
        ...(opts.cimd ? { client_id_metadata_document_supported: true } : {}),
      });
    }
    if (url === `${AS}/register`) {
      return json({ client_id: "dcr-client-1", ...JSON.parse(body) }, 201);
    }
    if (url === `${AS}/token`) {
      if (body.includes("grant_type=refresh_token")) {
        if (opts.refreshOk === false) return json({ error: "invalid_grant" }, 400);
        return json({ access_token: "fake-at-2", token_type: "Bearer", expires_in: 3600 });
      }
      return json({
        access_token: "fake-at-1",
        token_type: "Bearer",
        expires_in: 3600,
        refresh_token: "fake-rt-1",
        id_token: idToken({ email: "creator@example.com" }),
      });
    }
    return new Response("not found", { status: 404 });
  });
  return { fetch: f as unknown as typeof fetch, calls };
}

describe("connect helpers", () => {
  it("keeps returnTo same-origin and reads a label from the id_token", () => {
    expect(safeReturnTo("/dashboard?connected=monid")).toBe("/dashboard?connected=monid");
    expect(safeReturnTo("https://evil.example")).toBe("/dashboard");
    expect(safeReturnTo("//evil.example")).toBe("/dashboard");
    expect(safeReturnTo(null)).toBe("/dashboard");
    expect(labelFromIdToken(idToken({ email: "a@b.c" }))).toBe("a@b.c");
    expect(labelFromIdToken("garbage")).toBeNull();
    expect(connectPath("higgsfield")).toBe("/connect/higgsfield");
  });

  it("publishes June's client metadata document for CIMD", () => {
    const m = clientMetadata(BASE);
    expect(m.client_id).toBe(`${BASE}/oauth/june-mcp-client.json`);
    expect(m.redirect_uris).toEqual([
      `${BASE}/connect/monid/callback`,
      `${BASE}/connect/higgsfield/callback`,
    ]);
    expect(m.token_endpoint_auth_method).toBe("none");
  });
});

describe.skipIf(!hasDb)("connections (mocked OAuth servers)", () => {
  const db = testDb();
  afterAll(async () => {
    setConnectDeps({});
    await db.delete(mcpClients).where(eq(mcpClients.redirectUri, `${BASE}/connect/monid/callback`));
    await cleanupCreators(db);
    await closeDb();
  });

  it("loadCreator works for keyless creators (they use their Monid connection)", async () => {
    const creator = await makeCreator(db);
    await db
      .update(creators)
      .set({ monidKeyEnc: null, monidKeyHint: null, monidKeyLookup: null })
      .where(eq(creators.id, creator.id));
    const loaded = await loadCreator(creator.id);
    expect(loaded).toMatchObject({ id: creator.id, monidApiKey: null });
    await expect(loadCreator("00000000-0000-4000-8000-000000000000")).rejects.toThrow(/Reconnect/);
  });

  it("Monid: registers June (DCR), runs PKCE and stores the tokens encrypted", async () => {
    const creator = await makeCreator(db);
    const oauth = fakeOAuth();
    const deps = { db, fetch: oauth.fetch, base: BASE };
    const url = await startConnect(creator.id, "monid", "/dashboard?connected=monid", deps);
    expect(url.origin + url.pathname).toBe(`${AS}/authorize`);
    expect(url.searchParams.get("client_id")).toBe("dcr-client-1");
    expect(url.searchParams.get("redirect_uri")).toBe(`${BASE}/connect/monid/callback`);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("resource")).toBe("https://mcp.monid.ai/v1");
    expect(url.searchParams.get("scope")).toContain("offline_access");
    // Without user:org:read the token has no workspace and Monid answers every call with 401
    // "Re-authorize to select a workspace."
    expect(url.searchParams.get("scope")?.split(" ")).toContain("user:org:read");
    const state = url.searchParams.get("state") ?? "";
    expect(state.length).toBeGreaterThan(20);

    // The registration is reused on the next sign-in.
    await startConnect(creator.id, "monid", "/dashboard", deps);
    expect(oauth.calls.filter((c) => c.url === `${AS}/register`)).toHaveLength(1);

    const res = await finishConnect("monid", { code: "fake-code", state }, deps);
    expect(res).toEqual({
      ok: true,
      creatorId: creator.id,
      provider: "monid",
      returnTo: "/dashboard?connected=monid",
    });
    const [row] = await db
      .select()
      .from(connections)
      .where(and(eq(connections.creatorId, creator.id), eq(connections.provider, "monid")));
    expect(row?.accountLabel).toBe("creator@example.com");
    expect(row?.accessTokenEnc).not.toContain("fake-at-1");
    expect(row?.refreshTokenEnc).not.toContain("fake-rt-1");
    const tokenCall = oauth.calls.find((c) => c.url === `${AS}/token`);
    expect(tokenCall?.body).toContain("code_verifier=");

    // A state works once.
    expect(await finishConnect("monid", { code: "fake-code", state }, deps)).toMatchObject({
      ok: false,
      reason: "bad_state",
    });
    setConnectDeps({ db });
    expect(await isConnected(creator.id, "monid")).toBe(true);
    expect(await listConnections(creator.id)).toMatchObject([
      { provider: "monid", accountLabel: "creator@example.com" },
    ]);
  });

  it("Monid: registers again when the stored registration lacks a scope June now asks for", async () => {
    const creator = await makeCreator(db);
    const redirectUri = `${BASE}/connect/monid/callback`;
    await db.delete(mcpClients).where(eq(mcpClients.redirectUri, redirectUri));
    await db.insert(mcpClients).values({
      provider: "monid",
      redirectUri,
      clientId: "old-client",
      metadata: { scope: "email offline_access openid profile" },
    });
    const oauth = fakeOAuth();
    const url = await startConnect(creator.id, "monid", "/dashboard", {
      db,
      fetch: oauth.fetch,
      base: BASE,
    });
    expect(oauth.calls.filter((c) => c.url === `${AS}/register`)).toHaveLength(1);
    expect(url.searchParams.get("client_id")).toBe("dcr-client-1");
    const rows = await db.select().from(mcpClients).where(eq(mcpClients.redirectUri, redirectUri));
    expect(rows.map((r) => r.clientId)).toEqual(["dcr-client-1"]);
  });

  it("Higgsfield: uses CIMD (client_id = June's metadata URL), no registration", async () => {
    const creator = await makeCreator(db);
    const oauth = fakeOAuth({ cimd: true });
    const url = await startConnect(creator.id, "higgsfield", "/dashboard", {
      db,
      fetch: oauth.fetch,
      base: BASE,
    });
    expect(url.searchParams.get("client_id")).toBe(`${BASE}/oauth/june-mcp-client.json`);
    expect(oauth.calls.some((c) => c.url === `${AS}/register`)).toBe(false);
    const [pending] = await db
      .select()
      .from(connectStates)
      .where(eq(connectStates.creatorId, creator.id));
    expect(pending?.provider).toBe("higgsfield");
    expect(pending?.codeVerifierEnc.startsWith("v1:")).toBe(true);
  });

  it("refuses a denied sign-in and an unknown state", async () => {
    const oauth = fakeOAuth();
    const deps = { db, fetch: oauth.fetch, base: BASE };
    expect(await finishConnect("monid", { code: null, state: "nope" }, deps)).toMatchObject({
      ok: false,
      reason: "bad_state",
    });
    const creator = await makeCreator(db);
    const url = await startConnect(creator.id, "monid", "/dashboard", deps);
    const state = url.searchParams.get("state");
    expect(
      await finishConnect("monid", { code: null, state, error: "access_denied" }, deps),
    ).toMatchObject({ ok: false, reason: "denied" });
  });

  async function connect(creatorId: string, expiresAt: Date | null, refresh: string | null) {
    await db
      .insert(connections)
      .values({
        creatorId,
        provider: "monid",
        accessTokenEnc: encryptSecret("fake-at-old"),
        refreshTokenEnc: refresh ? encryptSecret(refresh) : null,
        expiresAt,
        accountLabel: "me@example.com",
      })
      .onConflictDoNothing();
  }

  const okResult: ConnectedToolResult = { content: [{ type: "text", text: "{}" }] };

  it("callConnectedTool: refreshes an expired token, then calls with the new one", async () => {
    const creator = await makeCreator(db);
    await connect(creator.id, new Date(Date.now() - 1000), "fake-rt-1");
    const caller = vi.fn(async () => okResult);
    setConnectDeps({ db, caller, fetch: fakeOAuth().fetch });
    expect(await callConnectedTool(creator.id, "monid", "monid_run", { a: 1 })).toBe(okResult);
    expect(caller).toHaveBeenCalledWith("monid", "fake-at-2", "monid_run", { a: 1 });
    expect((await listConnections(creator.id)).map((c) => c.provider)).toEqual(["monid"]);
    expect(await isConnected(creator.id, "monid")).toBe(true);
  });

  it("callConnectedTool: on 401 it refreshes once and retries", async () => {
    const creator = await makeCreator(db);
    await connect(creator.id, null, "fake-rt-1");
    const caller = vi
      .fn<(...a: unknown[]) => Promise<ConnectedToolResult | "unauthorized">>()
      .mockResolvedValueOnce("unauthorized")
      .mockResolvedValueOnce(okResult);
    setConnectDeps({ db, caller, fetch: fakeOAuth().fetch });
    expect(await callConnectedTool(creator.id, "monid", "monid_get_run", {})).toBe(okResult);
    expect(caller.mock.calls.map((c) => c[1])).toEqual(["fake-at-old", "fake-at-2"]);
  });

  it("callConnectedTool: a failed refresh deletes the connection and throws NotConnectedError", async () => {
    const creator = await makeCreator(db);
    await connect(creator.id, new Date(Date.now() - 1000), "fake-rt-1");
    setConnectDeps({ db, caller: vi.fn(), fetch: fakeOAuth({ refreshOk: false }).fetch });
    await expect(callConnectedTool(creator.id, "monid", "monid_run", {})).rejects.toBeInstanceOf(
      NotConnectedError,
    );
    expect(await isConnected(creator.id, "monid")).toBe(false);
    // Never connected at all:
    await expect(callConnectedTool(creator.id, "higgsfield", "x", {})).rejects.toBeInstanceOf(
      NotConnectedError,
    );
  });
});
