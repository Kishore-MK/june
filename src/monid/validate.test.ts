import { describe, expect, it } from "vitest";
import { FAKE_KEY, json, scriptedFetch } from "./testing";
import { KEY_REASONS, validateMonidKey } from "./validate";

function whoami(scopes: string[], extra: Record<string, unknown> = {}) {
  return json(200, {
    credential: { kind: "api_key", scopes, defaultScopes: scopes, ...extra },
    identities: [],
    identityProviders: [],
  });
}

describe("validateMonidKey", () => {
  it("calls the free whoami route with the key and accepts runs:create + runs:get", async () => {
    const { fetch, calls } = scriptedFetch([whoami(["runs:create", "runs:get"])]);
    expect(await validateMonidKey(FAKE_KEY, { fetch })).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe("GET");
    expect(calls[0]?.url).toBe("https://api.monid.ai/v1/auth/whoami");
    expect(calls[0]?.headers.authorization).toBe(`Bearer ${FAKE_KEY}`);
  });

  it.each([[["*"]], [["runs:*"]], [["runs:create", "runs:get", "wallet:read"]]])(
    "accepts scopes %j",
    async (scopes) => {
      const { fetch } = scriptedFetch([whoami(scopes)]);
      expect(await validateMonidKey(FAKE_KEY, { fetch })).toEqual({ ok: true });
    },
  );

  it("rejects a key without runs:create", async () => {
    const { fetch } = scriptedFetch([whoami(["wallet:read", "runs:get"])]);
    expect(await validateMonidKey(FAKE_KEY, { fetch })).toEqual({
      ok: false,
      reason: "That key can't run endpoints (missing runs:create scope)",
    });
  });

  it("rejects a key without runs:get (async runs could not be read)", async () => {
    const { fetch } = scriptedFetch([whoami(["runs:create"])]);
    expect(await validateMonidKey(FAKE_KEY, { fetch })).toEqual({
      ok: false,
      reason: KEY_REASONS.noGetScope,
    });
  });

  it("rejects an expired key", async () => {
    const { fetch } = scriptedFetch([whoami(["*"], { expiresAt: "2026-01-01T00:00:00Z" })]);
    const now = () => Date.parse("2026-12-20T00:00:00Z");
    expect(await validateMonidKey(FAKE_KEY, { fetch, now })).toEqual({
      ok: false,
      reason: KEY_REASONS.invalid,
    });
  });

  it.each([
    [401, "That key didn't work. Copy it again from app.monid.ai"],
    [403, KEY_REASONS.noWorkspace],
    [429, KEY_REASONS.busy],
    [500, KEY_REASONS.unreachable],
  ])("maps HTTP %i to a friendly reason", async (status, reason) => {
    const { fetch } = scriptedFetch([json(status, { code: status, message: "m", errorCode: "X" })]);
    expect(await validateMonidKey(FAKE_KEY, { fetch })).toEqual({ ok: false, reason });
  });

  it("reports an unreachable Monid (timeout or network error)", async () => {
    const { fetch } = scriptedFetch([new Error("The operation was aborted due to timeout")]);
    expect(await validateMonidKey(FAKE_KEY, { fetch })).toEqual({
      ok: false,
      reason: KEY_REASONS.unreachable,
    });
  });

  it("answers within the timeout when Monid hangs", async () => {
    const hang: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    const started = Date.now();
    const out = await validateMonidKey(FAKE_KEY, { fetch: hang, timeoutMs: 50 });
    expect(out).toEqual({ ok: false, reason: KEY_REASONS.unreachable });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it.each([[""], ["short"], ["has space inside the key"], ["line\nbreak-key-value"]])(
    "rejects %j without calling Monid",
    async (key) => {
      const { fetch, calls } = scriptedFetch([whoami(["*"])]);
      expect(await validateMonidKey(key, { fetch })).toEqual({
        ok: false,
        reason: KEY_REASONS.invalid,
      });
      expect(calls).toHaveLength(0);
    },
  );
});
