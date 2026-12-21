import { describe, expect, it, vi } from "vitest";
import { type ConnectedToolResult, NotConnectedError } from "@/connect";
import { anyapiUserPosts } from "./adapters";
import realX from "./fixtures/real/anyapi_twitter.user_posts.json";
import { runMonidFor } from "./for-creator";
import { mcpRunner, runBody } from "./mcp-run";
import type { RunOptions, RunOutcome } from "./run";

const text = (v: unknown): ConnectedToolResult => ({
  content: [{ type: "text", text: JSON.stringify(v) }],
});
const REQ = {
  provider: "anyapi",
  endpoint: "/twitter.user_posts",
  input: { body: { handle: "creator_1" } },
  maxCost: 0.001,
};

function opts(now = { t: 0 }): RunOptions {
  return {
    apiKey: "",
    idempotencyKey: "k",
    deadline: 60_000,
    now: () => now.t,
    sleep: async (ms) => {
      now.t += ms;
    },
  };
}

describe("mcpRunner (Monid through the creator's connection)", () => {
  it("calls monid_run, polls monid_get_run until COMPLETED, and the adapter reads the output", async () => {
    const call = vi
      .fn()
      .mockResolvedValueOnce(text({ runId: "run_1", status: "RUNNING" }))
      .mockResolvedValueOnce({
        content: [],
        structuredContent: {
          runId: "run_1",
          status: "COMPLETED",
          output: realX,
          cost: { value: 0.0003 },
        },
      });
    const out = await mcpRunner("c1", call)(REQ, opts());
    expect(call.mock.calls[0]).toEqual([
      "c1",
      "monid",
      "monid_run",
      {
        provider: "anyapi",
        endpoint: "/twitter.user_posts",
        input: { body: { handle: "creator_1" } },
      },
    ]);
    expect(call.mock.calls[1]).toEqual(["c1", "monid", "monid_get_run", { runId: "run_1" }]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.costUsd).toBe(0.0003);
    const posts = anyapiUserPosts.normalize(out.output, { handle: "creator_1", limit: 20 });
    expect(posts.status).toBe("ok");
    if (posts.status === "ok") expect(posts.posts.length).toBeGreaterThan(0);
  });

  it("maps terminal failures, timeouts and a missing connection to RunOutcome kinds", async () => {
    const run = (v: unknown) => mcpRunner("c1", vi.fn().mockResolvedValue(text(v)))(REQ, opts());
    expect(((await run({ runId: "r", status: "BLOCKED" })) as { kind: string }).kind).toBe(
      "blocked",
    );
    expect(((await run({ runId: "r", status: "FAILED" })) as { kind: string }).kind).toBe("failed");
    expect(
      (
        (await run({
          runId: "r",
          status: "COMPLETED",
          providerResponse: { httpStatus: 404 },
        })) as { kind: string }
      ).kind,
    ).toBe("not_found");
    // Still RUNNING at the deadline: pending (the next visit resumes).
    const pending = await mcpRunner(
      "c1",
      vi.fn().mockResolvedValue(text({ runId: "r", status: "RUNNING" })),
    )(REQ, { ...opts(), deadline: 12_000 });
    expect((pending as { kind: string }).kind).toBe("pending");
    const gone = await mcpRunner("c1", vi.fn().mockRejectedValue(new NotConnectedError("monid")))(
      REQ,
      opts(),
    );
    expect((gone as { kind: string }).kind).toBe("unauthorized");
    const bad = await mcpRunner(
      "c1",
      vi.fn().mockResolvedValue({ content: [{ type: "text", text: "oops" }], isError: true }),
    )(REQ, opts());
    expect(bad.ok).toBe(false);
  });

  it("reads the run from structuredContent, a nested run, or JSON text", () => {
    expect(runBody({ content: [], structuredContent: { run: { status: "COMPLETED" } } })).toEqual({
      status: "COMPLETED",
    });
    expect(runBody(text({ status: "RUNNING", runId: "x" }))?.runId).toBe("x");
    expect(runBody({ content: [{ type: "text", text: "not json" }] })).toBeNull();
  });
});

describe("runMonidFor", () => {
  const done: RunOutcome = {
    ok: true,
    status: "COMPLETED",
    runId: "r",
    output: { rows: [] },
    costUsd: 0,
    providerStatus: 200,
  };
  const req = { provider: "sft", endpoint: "/free/youtube/search", input: { query: "launch" } };

  it("uses the Monid connection first", async () => {
    const connectionRunner = vi.fn(async () => done);
    const keyRunner = vi.fn(async () => done);
    const res = await runMonidFor("c1", req, {
      connected: async () => true,
      apiKeyFor: async () => "mk_test_fake",
      connectionRunner,
      keyRunner,
    });
    expect(res).toEqual({ ok: true, output: { rows: [] }, costUsd: 0 });
    expect(connectionRunner).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "sft", input: { body: { query: "launch" } } }),
      expect.anything(),
    );
    expect(keyRunner).not.toHaveBeenCalled();
  });

  it("falls back to the legacy key, and says not_connected with neither", async () => {
    const keyRunner = vi.fn(async (_req: unknown, _opts: RunOptions) => done);
    const res = await runMonidFor("c1", req, {
      connected: async () => false,
      apiKeyFor: async () => "mk_test_fake",
      keyRunner,
    });
    expect(res.ok).toBe(true);
    expect(keyRunner.mock.calls[0]?.[1]).toMatchObject({ apiKey: "mk_test_fake" });
    const none = await runMonidFor("c1", req, {
      connected: async () => false,
      apiKeyFor: async () => null,
    });
    expect(none).toMatchObject({ ok: false, reason: "not_connected" });
    const failed = await runMonidFor("c1", req, {
      connected: async () => true,
      connectionRunner: async () => ({
        ok: false,
        kind: "failed",
        status: "FAILED",
        runId: "r",
        costUsd: 0,
        httpStatus: null,
        errorCode: null,
      }),
    });
    expect(failed).toMatchObject({ ok: false, reason: "failed" });
  });
});
