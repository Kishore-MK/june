import { beforeEach, describe, expect, it, vi } from "vitest";

// connection() needs a Next.js request scope; outside Next it only has to resolve.
vi.mock("next/server", () => ({ connection: async () => undefined }));

const EXACT_LINK =
  "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=June&connectorUrl=https%3A%2F%2Fjune.kishrex.com%2Fmcp";

beforeEach(() => {
  vi.resetModules(); // src/env.ts caches the parsed env per module instance
  vi.unstubAllEnvs();
  vi.stubEnv("JUNE_BASE_URL", "https://june.kishrex.com");
});

describe("GET /setup", () => {
  it("returns agent-readable markdown with the exact install link", async () => {
    const { GET } = await import("../../app/setup/route");
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    const body = await res.text();
    expect(body).toContain(`[Add June to Claude](${EXACT_LINK})`);
    expect(body).toContain("Tap Add, then Connect.");
    expect(body).toContain("https://june.kishrex.com/mcp");
    expect(body).toContain("cannot add connectors yourself");
    expect(body).toContain("chatgpt.com/plugins");
  });
});

describe("GET /llms.txt", () => {
  it("returns 200 with links to /setup and the connector", async () => {
    const { GET } = await import("../../app/llms.txt/route");
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    const body = await res.text();
    expect(body.startsWith("# June")).toBe(true);
    expect(body).toContain("https://june.kishrex.com/setup");
    expect(body).toContain("https://june.kishrex.com/mcp");
  });
});
