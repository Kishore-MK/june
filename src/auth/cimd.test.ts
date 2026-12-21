import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, schema } from "@/db/client";
import { CIMD_TIMEOUT_MS, fetchClientMetadata } from "./clients";
import { baseUrl } from "./config";
import { randomToken } from "./crypto";
import { authorizeLimiter } from "./rate-limit";
import {
  cleanup,
  fakeKey,
  openAuthorize,
  pkce,
  submitForm,
  token,
  trackClient,
} from "./test-helpers";

vi.mock("@/monid", () => ({ validateMonidKey: async () => ({ ok: true }) }));

// No real network: internal.example resolves to a private address, everything else is public.
vi.mock("node:dns/promises", () => ({
  lookup: vi.fn(async (host: string) =>
    host.startsWith("internal.")
      ? [{ address: "10.0.0.8", family: 4 }]
      : [{ address: "93.184.216.34", family: 4 }],
  ),
}));

const fetchMock = vi.fn<typeof fetch>();

function docUrl(host = "client.example.com") {
  const url = `https://${host}/oauth/${randomToken(8)}.json`;
  trackClient(url);
  return url;
}

function serve(doc: unknown, init: ResponseInit = {}) {
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify(doc), {
      status: 200,
      headers: { "content-type": "application/json", ...(init.headers ?? {}) },
      ...init,
    }),
  );
}

function open(clientId: string, redirectUri: string) {
  const { challenge, verifier } = pkce();
  return openAuthorize({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "cimd",
  }).then((p) => ({ ...p, verifier }));
}

beforeEach(() => {
  authorizeLimiter.reset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await cleanup();
  await db().$client.end();
});

describe("Client ID Metadata Documents", () => {
  it("fetches, validates and caches the document, then completes the flow", async () => {
    const clientId = docUrl();
    const callback = "https://claude.ai/api/mcp/auth_callback";
    serve(
      {
        client_id: clientId,
        client_name: "Claude",
        redirect_uris: [callback],
        token_endpoint_auth_method: "none",
      },
      { headers: { "cache-control": "max-age=600" } },
    );
    const page = await open(clientId, callback);
    expect(page.res.status).toBe(200);
    expect(page.html).toContain("<b>Claude</b> wants to use your June account");
    const [call] = fetchMock.mock.calls;
    expect(String(call?.[0])).toBe(clientId);
    expect(call?.[1]?.redirect).toBe("error");

    const [row] = await db()
      .select()
      .from(schema.oauthClients)
      .where(eq(schema.oauthClients.clientId, clientId));
    expect(row?.kind).toBe("cimd");
    expect(row?.redirectUris).toEqual([callback]);

    // Second visit is served from the cache: no new fetch.
    const again = await open(clientId, callback);
    expect(again.res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const res = await submitForm({
      tx: again.tx ?? "",
      cookie: again.cookie,
      key: fakeKey(),
      x: "june",
    });
    expect(res.status).toBe(303);
    const code = new URL(res.headers.get("location") ?? "").searchParams.get("code") ?? "";
    const t = await token({
      grant_type: "authorization_code",
      code,
      client_id: clientId,
      redirect_uri: callback,
      code_verifier: again.verifier,
      resource: `${baseUrl()}/mcp`,
    });
    expect(t.res.status).toBe(200);
  });

  it("accepts Claude Code's loopback redirect on any port", async () => {
    const clientId = docUrl();
    serve({
      client_id: clientId,
      client_name: "Claude Code",
      redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"],
      token_endpoint_auth_method: "none",
    });
    const page = await open(clientId, "http://localhost:53682/callback");
    expect(page.res.status).toBe(200);
    expect(page.html).toContain("runs on your own computer");
    expect(page.res.headers.get("content-security-policy")).toContain(
      "form-action 'self' http://localhost:53682",
    );
  });

  it("refuses a document whose client_id differs from its URL", async () => {
    const clientId = docUrl();
    serve({
      client_id: "https://attacker.example/doc.json",
      redirect_uris: ["https://claude.ai/cb"],
    });
    const page = await open(clientId, "https://claude.ai/cb");
    expect(page.res.status).toBe(400);
    expect(page.html).toContain("does not match its URL");
  });

  it("refuses a redirect_uri the document does not list", async () => {
    const clientId = docUrl();
    serve({ client_id: clientId, redirect_uris: ["https://claude.ai/cb"] });
    const page = await open(clientId, "https://evil.example/cb");
    expect(page.res.status).toBe(400);
    expect(page.res.headers.get("location")).toBeNull();
  });

  it("never fetches a private address", async () => {
    const clientId = docUrl("internal.example.com");
    const page = await open(clientId, "https://claude.ai/cb");
    expect(page.res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses documents over 64 KB and non-200 answers", async () => {
    const big = docUrl();
    serve({ client_id: big, redirect_uris: ["https://claude.ai/cb"], pad: "x".repeat(70 * 1024) });
    expect((await open(big, "https://claude.ai/cb")).html).toContain("too large");

    const missing = docUrl();
    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 404 }));
    expect((await open(missing, "https://claude.ai/cb")).html).toContain("HTTP 404");
  });

  it("gives up after the timeout and aborts the fetch", async () => {
    let signal: AbortSignal | undefined;
    fetchMock.mockImplementationOnce((_url, init) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    });
    await expect(fetchClientMetadata(docUrl(), { timeoutMs: 50 })).rejects.toThrow("timed out");
    expect(signal?.aborted).toBe(true);
    expect(CIMD_TIMEOUT_MS).toBe(5_000);
  });
});
