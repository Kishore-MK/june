import { describe, expect, it } from "vitest";
import { canFallBack, costOf, type RunRequest, retryAfterMs, runEndpoint } from "./run";
import { FAKE_KEY, fakeClock, json, scriptedFetch } from "./testing";

const req: RunRequest = {
  provider: "anyapi",
  endpoint: "/twitter.user_posts",
  input: { body: { handle: "june_demo" } },
  maxCost: 0.001,
};

function completed(output: unknown, extra: Record<string, unknown> = {}) {
  return {
    runId: "run_1",
    provider: "anyapi",
    endpoint: "/twitter.user_posts",
    status: "COMPLETED",
    providerResponse: { httpStatus: 200 },
    price: { type: "PER_CALL", amount: { value: 0.0003, currency: "USD" } },
    cost: { value: 0.0003, currency: "USD" },
    output,
    createdAt: "2026-12-20T10:00:00Z",
    ...extra,
  };
}

function setup(replies: Parameters<typeof scriptedFetch>[0], budgetMs = 60_000) {
  const clock = fakeClock();
  const { fetch, calls } = scriptedFetch(replies);
  const run = () =>
    runEndpoint(req, {
      apiKey: FAKE_KEY,
      idempotencyKey: "june-abc",
      deadline: clock.now() + budgetMs,
      fetch,
      now: clock.now,
      sleep: clock.sleep,
    });
  return { clock, calls, run };
}

describe("runEndpoint request", () => {
  it("posts the nested input with maxCost, bearer key and idempotency key", async () => {
    const { calls, run } = setup([json(200, completed({ found: true }))]);
    const out = await run();
    expect(out.ok).toBe(true);
    expect(calls).toHaveLength(1);
    const [c] = calls;
    expect(c?.url).toBe("https://api.monid.ai/v1/run");
    expect(c?.method).toBe("POST");
    expect(c?.headers.authorization).toBe(`Bearer ${FAKE_KEY}`);
    expect(c?.headers["idempotency-key"]).toBe("june-abc");
    expect(c?.headers["content-type"]).toBe("application/json");
    expect(c?.body).toEqual({
      provider: "anyapi",
      endpoint: "/twitter.user_posts",
      input: { body: { handle: "june_demo" } },
      maxCost: 0.001,
    });
  });
});

describe("runEndpoint sync answers", () => {
  it("returns output and cost on COMPLETED with a 2xx provider status", async () => {
    const { run } = setup([json(200, completed({ found: true, data: { tweets: [] } }))]);
    expect(await run()).toEqual({
      ok: true,
      status: "COMPLETED",
      runId: "run_1",
      output: { found: true, data: { tweets: [] } },
      costUsd: 0.0003,
      providerStatus: 200,
    });
  });

  it("reads providerResponse.httpStatus: a provider 404 is not_found", async () => {
    const body = completed(null, { providerResponse: { httpStatus: 404, error: { msg: "x" } } });
    const out = await setup([json(404, body)]).run();
    expect(out).toMatchObject({ ok: false, kind: "not_found", runId: "run_1" });
    expect(canFallBack("not_found")).toBe(false);
  });

  it("treats other provider errors (incl. 502 for the provider's own 402) as fallback-able", async () => {
    const body = completed(null, { providerResponse: { httpStatus: 402 }, cost: undefined });
    const out = await setup([json(502, body)]).run();
    expect(out).toMatchObject({ ok: false, kind: "provider_error", costUsd: 0 });
    expect(canFallBack("provider_error")).toBe(true);
  });

  it("maps BLOCKED with Monid's reason and does not fall back", async () => {
    const body = {
      runId: "run_b",
      status: "BLOCKED",
      provider: "anyapi",
      endpoint: "/twitter.user_posts",
      reason: "Workspace budget of $1.00 reached",
      price: {},
      controls: [],
      createdAt: "x",
      completedAt: "x",
    };
    const out = await setup([json(200, body)]).run();
    expect(out).toMatchObject({
      ok: false,
      kind: "blocked",
      reason: "Workspace budget of $1.00 reached",
    });
    expect(canFallBack("blocked")).toBe(false);
  });

  it("maps a 408 TIMED_OUT run", async () => {
    const out = await setup([json(408, { ...completed(null), status: "TIMED_OUT" })]).run();
    expect(out).toMatchObject({ ok: false, kind: "timed_out", status: "TIMED_OUT" });
  });
});

describe("runEndpoint async runs", () => {
  it("polls GET /v1/runs/{runId} after a 202 until COMPLETED", async () => {
    const accepted = {
      runId: "run_a",
      provider: "sft",
      endpoint: "/free/instagram/posts",
      status: "RUNNING",
      price: {},
      createdAt: "x",
    };
    const { calls, run, clock } = setup([
      json(202, accepted),
      json(200, { ...accepted, status: "RUNNING", input: {} }),
      json(200, {
        ...completed({ posts: [] }),
        runId: "run_a",
        cost: { value: 0, currency: "USD" },
      }),
    ]);
    const out = await run();
    expect(out).toMatchObject({ ok: true, runId: "run_a", output: { posts: [] }, costUsd: 0 });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "POST https://api.monid.ai/v1/run",
      "GET https://api.monid.ai/v1/runs/run_a",
      "GET https://api.monid.ai/v1/runs/run_a",
    ]);
    expect(calls[1]?.headers.authorization).toBe(`Bearer ${FAKE_KEY}`);
    expect(clock.slept).toEqual([1000, 2000]);
  });

  it("returns pending with the run id when the deadline passes", async () => {
    const accepted = {
      runId: "run_slow",
      status: "RUNNING",
      provider: "sft",
      endpoint: "/e",
      price: {},
      createdAt: "x",
    };
    const { run, calls } = setup([json(202, accepted), json(200, accepted)], 10_000);
    const out = await run();
    expect(out).toMatchObject({ ok: false, kind: "pending", runId: "run_slow", status: "RUNNING" });
    expect(canFallBack("pending")).toBe(false);
    // 1 POST + polls at t=1s, 3s, 6s, 9s; then it waits out the last second and stops at 10 s.
    expect(calls.length).toBe(5);
  });

  it("keeps polling through a transient 5xx", async () => {
    const accepted = {
      runId: "run_t",
      status: "READY",
      provider: "sft",
      endpoint: "/e",
      price: {},
      createdAt: "x",
    };
    const { run } = setup([
      json(202, accepted),
      json(503, { code: 503, message: "busy", errorCode: "SERVICE_UNAVAILABLE" }),
      json(200, { ...completed([]), runId: "run_t" }),
    ]);
    expect(await run()).toMatchObject({ ok: true, runId: "run_t" });
  });
});

describe("runEndpoint refusals", () => {
  const err = (code: number, errorCode: string) => json(code, { code, message: "m", errorCode });

  it.each([
    [401, "UNAUTHENTICATED", "unauthorized", false],
    [402, "WALLET_INSUFFICIENT_FUNDS", "insufficient_funds", false],
    [403, "INSUFFICIENT_SCOPE", "forbidden", false],
    [400, "MAX_COST_EXCEEDED", "max_cost_exceeded", true],
    [400, "VALIDATION_FAILED", "bad_request", true],
    [404, "NOT_FOUND", "bad_request", true],
    [410, "ENDPOINT_RETIRED", "endpoint_retired", true],
    [500, "INTERNAL_ERROR", "failed", true],
    [429, "FREE_LOOKUPS_USED", "free_quota_used", true],
  ] as const)("%i %s → %s (fallback: %s)", async (status, code, kind, fallback) => {
    const { run, calls } = setup([err(status, code)]);
    const out = await run();
    expect(out).toMatchObject({ ok: false, kind, status: code, httpStatus: status, costUsd: 0 });
    expect(canFallBack(kind)).toBe(fallback);
    expect(calls).toHaveLength(1);
  });

  it("retries a 429 once after Retry-After, with the same idempotency key", async () => {
    const { run, calls, clock } = setup([
      json(
        429,
        { code: 429, message: "slow down", errorCode: "RATE_LIMITED" },
        { "retry-after": "3" },
      ),
      json(200, completed({ ok: 1 })),
    ]);
    expect(await run()).toMatchObject({ ok: true });
    expect(clock.slept).toEqual([3000]);
    expect(calls.map((c) => c.headers["idempotency-key"])).toEqual(["june-abc", "june-abc"]);
  });

  it("gives up after the second 429", async () => {
    const r429 = json(
      429,
      { code: 429, message: "m", errorCode: "RATE_LIMITED" },
      { "retry-after": "1" },
    );
    const { run, calls } = setup([r429, r429]);
    expect(await run()).toMatchObject({ ok: false, kind: "rate_limited" });
    expect(calls).toHaveLength(2);
  });

  it("repeats with the same key while the first request is still starting (409)", async () => {
    const { run, calls } = setup([
      json(409, { code: 409, message: "m", errorCode: "IDEMPOTENCY_KEY_IN_USE" }),
      json(200, completed({})),
    ]);
    expect(await run()).toMatchObject({ ok: true });
    expect(calls.map((c) => c.headers["idempotency-key"])).toEqual(["june-abc", "june-abc"]);
  });

  it("uses a fresh key once after 422 IDEMPOTENCY_KEY_REUSED", async () => {
    const { run, calls } = setup([
      json(422, { code: 422, message: "m", errorCode: "IDEMPOTENCY_KEY_REUSED" }),
      json(200, completed({})),
    ]);
    expect(await run()).toMatchObject({ ok: true });
    const [first, second] = calls.map((c) => c.headers["idempotency-key"] ?? "");
    expect(first).toBe("june-abc");
    expect(second).toMatch(/^june-abc:[0-9a-f-]{36}$/);
  });

  it("maps a network failure", async () => {
    const { run } = setup([new Error("ECONNRESET")]);
    expect(await run()).toMatchObject({ ok: false, kind: "network", status: "NETWORK_ERROR" });
  });

  it("never starts a run after the deadline", async () => {
    const clock = fakeClock();
    const { fetch, calls } = scriptedFetch([json(200, completed({}))]);
    const out = await runEndpoint(req, {
      apiKey: FAKE_KEY,
      idempotencyKey: "k",
      deadline: clock.now() - 1,
      fetch,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(out).toMatchObject({ ok: false, kind: "timed_out" });
    expect(calls).toHaveLength(0);
  });
});

describe("helpers", () => {
  it("reads cost from cost.value or the deprecated micro-dollar billing", () => {
    expect(costOf({ cost: { value: 0.0004, currency: "USD" } })).toBe(0.0004);
    expect(
      costOf({ billing: { reportedCost: { value: 556, unit: "MICRO_DOLLAR", currency: "USD" } } }),
    ).toBe(0.000556);
    expect(costOf({})).toBe(0);
    expect(costOf(null)).toBe(0);
  });

  it("parses Retry-After seconds and dates", () => {
    const now = Date.parse("2026-12-20T10:00:00Z");
    const r = (v?: string) =>
      new Response(null, { status: 429, headers: v ? { "retry-after": v } : {} });
    expect(retryAfterMs(r("5"), now)).toBe(5000);
    expect(retryAfterMs(r("Sun, 20 Dec 2026 10:00:04 GMT"), now)).toBe(4000);
    expect(retryAfterMs(r(), now)).toBe(2000);
  });
});
