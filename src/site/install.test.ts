import { afterEach, describe, expect, it, vi } from "vitest";
import { claudeInstallLink, normalizeBaseUrl, setupSentence } from "./install";

describe("claudeInstallLink", () => {
  it("builds Claude's prefilled link with the connector URL encoded", () => {
    expect(claudeInstallLink("https://june.kishrex.com/mcp")).toBe(
      "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=June&connectorUrl=https%3A%2F%2Fjune.kishrex.com%2Fmcp",
    );
  });

  it("encodes the name and any query characters", () => {
    const link = claudeInstallLink("https://x.dev/mcp?a=1&b=2", "June Dev");
    expect(link).toContain("connectorName=June%20Dev");
    expect(link).toContain("connectorUrl=https%3A%2F%2Fx.dev%2Fmcp%3Fa%3D1%26b%3D2");
  });
});

describe("normalizeBaseUrl", () => {
  it("drops trailing slashes and rejects non-URLs", () => {
    expect(normalizeBaseUrl(" https://june.kishrex.com/ ")).toBe("https://june.kishrex.com");
    expect(normalizeBaseUrl("june.kishrex.com")).toBeUndefined();
    expect(normalizeBaseUrl("javascript:alert(1)")).toBeUndefined();
    expect(normalizeBaseUrl("")).toBeUndefined();
    expect(normalizeBaseUrl(undefined)).toBeUndefined();
  });
});

describe("setupSentence", () => {
  it("points at /setup on the given deployment", () => {
    expect(setupSentence("https://june.kishrex.com")).toBe(
      "Set me up with June: https://june.kishrex.com/setup",
    );
  });
});

describe("siteLinks", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function freshSiteLinks() {
    vi.resetModules(); // src/env.ts caches the parsed env per module instance
    const mod = await import("./install");
    return mod.siteLinks();
  }

  it("uses JUNE_BASE_URL when the full server env is valid", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://u:p@localhost:5432/db");
    vi.stubEnv("JUNE_ENC_KEY", "dGVzdC1vbmx5LWtleS0zMi1ieXRlcy1sb25nLSEhISE=");
    vi.stubEnv("JUNE_BASE_URL", "https://preview.example.com");
    vi.stubEnv("JUNE_DEV_AUTH", "0");
    const links = await freshSiteLinks();
    expect(links.connectorUrl).toBe("https://preview.example.com/mcp");
    expect(links.baseUrl).toBe("https://preview.example.com");
    expect(links.installLink).toBe(claudeInstallLink("https://preview.example.com/mcp"));
    expect(links.setupSentence).toBe("Set me up with June: https://preview.example.com/setup");
  });

  it("reads JUNE_BASE_URL directly when DATABASE_URL is missing", async () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("JUNE_BASE_URL", "https://build.example.com/");
    const links = await freshSiteLinks();
    expect(links.connectorUrl).toBe("https://build.example.com/mcp");
    expect(links.setupUrl).toBe("https://build.example.com/setup");
  });

  it("falls back to june.kishrex.com when nothing usable is set", async () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("JUNE_BASE_URL", "not a url");
    const links = await freshSiteLinks();
    expect(links.connectorUrl).toBe("https://june.kishrex.com/mcp");
    expect(links.installLink).toBe(
      "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=June&connectorUrl=https%3A%2F%2Fjune.kishrex.com%2Fmcp",
    );
  });
});
