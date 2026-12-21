/** The june_research tool handler: input errors, the not-connected path and the text result. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolCtx } from "@/mcp/ctx";
import { juneResearch, RESEARCH_DESCRIPTION } from "@/mcp/tools/research";
import type { MonidResult } from "@/monid/for-creator";
import { clearResearchCache } from "./run";

const ctx = {
  creatorId: "00000000-0000-4000-8000-000000000001",
  now: () => new Date("2026-12-21T06:00:00.000Z"),
  dashboardUrl: () => "https://june.example/dashboard",
} as unknown as ToolCtx;

beforeEach(() => clearResearchCache());

describe("juneResearch", () => {
  it("explains how to fix a bad call", async () => {
    const res = await juneResearch(ctx, { kind: "launch" }, vi.fn());
    expect(res.isError).toBe(true);
    expect(res.content[0]?.text).toMatch(/`kind`.*`topic`/);
  });

  it("returns needsConnect with the dashboard link when Monid isn't connected", async () => {
    const run = vi.fn(
      async (): Promise<MonidResult> => ({ ok: false, reason: "not_connected", message: "x" }),
    );
    const res = await juneResearch(ctx, { kind: "launch", topic: "notes app" }, run);
    expect(res.isError).toBeFalsy();
    if (res.isError) return;
    expect(res.structuredContent).toMatchObject({
      needsConnect: "monid",
      url: "https://june.example/dashboard",
    });
    expect(JSON.parse(res.content[0]?.text ?? "{}").needsConnect).toBe("monid");
  });

  it("tells Claude to call it before writing a video", () => {
    expect(RESEARCH_DESCRIPTION).toMatch(/^Call before writing any video idea/);
  });
});
