import { describe, expect, it } from "vitest";
import {
  isAllowedRedirectUri,
  isCimdClientId,
  isPublicAddress,
  redirectUriMatches,
} from "./clients";
import { baseUrl, isOurResource } from "./config";
import {
  decryptSecret,
  encryptSecret,
  keyLookup,
  pkceChallenge,
  randomToken,
  sha256Hex,
} from "./crypto";
import { esc } from "./page";
import { createRateLimiter } from "./rate-limit";

describe("crypto", () => {
  it("round-trips a secret with AES-256-GCM in the v1 format", () => {
    const secret = `fake_monid_${randomToken(12)}`;
    const enc = encryptSecret(secret);
    expect(enc).toMatch(/^v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/);
    expect(enc).not.toContain(secret);
    expect(decryptSecret(enc)).toBe(secret);
    expect(encryptSecret(secret)).not.toBe(enc); // fresh IV every time
  });

  it("detects tampering without echoing the value", () => {
    const enc = encryptSecret("fake_monid_tamper");
    const parts = enc.split(":");
    const data = Buffer.from(parts[3] ?? "", "base64");
    data[0] = (data[0] ?? 0) ^ 1;
    const tampered = [parts[0], parts[1], parts[2], data.toString("base64")].join(":");
    expect(() => decryptSecret(tampered)).toThrow("Encrypted secret failed authentication");
    expect(() => decryptSecret("v2:a:b:c")).toThrow("unknown format");
  });

  it("derives a stable hex lookup value", () => {
    expect(keyLookup("fake_a")).toBe(keyLookup("fake_a"));
    expect(keyLookup("fake_a")).not.toBe(keyLookup("fake_b"));
    expect(keyLookup("fake_a")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("hashes and makes tokens", () => {
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(randomToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(randomToken());
  });

  it("implements PKCE S256 (RFC 7636 appendix B)", () => {
    expect(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });
});

describe("redirect URIs", () => {
  it("allows https and http loopback only", () => {
    expect(isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(isAllowedRedirectUri("http://localhost:3118/callback")).toBe(true);
    expect(isAllowedRedirectUri("http://127.0.0.1/callback")).toBe(true);
    expect(isAllowedRedirectUri("http://claude.ai/cb")).toBe(false);
    expect(isAllowedRedirectUri("https://claude.ai/cb#frag")).toBe(false);
    expect(isAllowedRedirectUri("https://user:pw@claude.ai/cb")).toBe(false);
    expect(isAllowedRedirectUri("cursor://callback")).toBe(false);
  });

  it("matches exactly, except the port of a loopback redirect (RFC 8252 §7.3)", () => {
    const reg = [
      "https://claude.ai/api/mcp/auth_callback",
      "http://localhost/callback",
      "http://127.0.0.1/callback",
    ];
    expect(redirectUriMatches(reg, "https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(redirectUriMatches(reg, "https://claude.ai/api/mcp/auth_callback/")).toBe(false);
    expect(redirectUriMatches(reg, "https://claude.ai/api/mcp/auth_callback?x=1")).toBe(false);
    expect(redirectUriMatches(reg, "https://claude.ai:8443/api/mcp/auth_callback")).toBe(false);
    expect(redirectUriMatches(reg, "http://localhost:53682/callback")).toBe(true);
    expect(redirectUriMatches(reg, "http://127.0.0.1:3118/callback")).toBe(true);
    expect(redirectUriMatches(reg, "http://localhost:53682/other")).toBe(false);
    expect(redirectUriMatches(reg, "http://evil.example:80/callback")).toBe(false);
  });
});

describe("resource indicators (RFC 8707)", () => {
  it("accepts this server's MCP URL and origin only", () => {
    expect(isOurResource(`${baseUrl()}/mcp`)).toBe(true);
    expect(isOurResource(`${baseUrl()}/mcp/`)).toBe(true);
    expect(isOurResource(baseUrl())).toBe(true);
    expect(isOurResource(`${baseUrl().toUpperCase()}/mcp`)).toBe(true);
    expect(isOurResource(`${baseUrl()}/MCP`)).toBe(false); // the path stays case-sensitive
    expect(isOurResource(`${baseUrl()}/mcp#frag`)).toBe(false);
    expect(isOurResource("https://other.example/mcp")).toBe(false);
    expect(isOurResource("not a url")).toBe(false);
  });
});

describe("CIMD client ids and SSRF guard", () => {
  it("accepts https URLs with a path only", () => {
    expect(isCimdClientId("https://claude.ai/oauth/claude-code-client-metadata")).toBe(true);
    expect(isCimdClientId("https://claude.ai")).toBe(false);
    expect(isCimdClientId("https://claude.ai/")).toBe(false);
    expect(isCimdClientId("http://claude.ai/client.json")).toBe(false);
    expect(isCimdClientId("https://claude.ai/a/../client.json")).toBe(false);
    expect(isCimdClientId("https://claude.ai/client.json#x")).toBe(false);
    expect(isCimdClientId("https://u:p@claude.ai/client.json")).toBe(false);
  });

  it("blocks private, loopback and link-local addresses", () => {
    for (const ip of [
      "10.1.2.3",
      "127.0.0.1",
      "169.254.169.254",
      "192.168.1.1",
      "172.20.0.1",
      "::1",
      "fd00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "0.0.0.0",
    ]) {
      expect(isPublicAddress(ip)).toBe(false);
    }
    expect(isPublicAddress("93.184.216.34")).toBe(true);
    expect(isPublicAddress("2606:4700::6810:84e5")).toBe(true);
    expect(isPublicAddress("example.com")).toBe(false);
  });
});

describe("rate limiter", () => {
  it("allows a burst, then refills over time", () => {
    let now = 0;
    const rl = createRateLimiter({ capacity: 2, refillPerSecond: 1, now: () => now });
    expect(rl.take("a")).toBe(true);
    expect(rl.take("a")).toBe(true);
    expect(rl.take("a")).toBe(false);
    expect(rl.take("b")).toBe(true);
    now += 1000;
    expect(rl.take("a")).toBe(true);
    expect(rl.take("a")).toBe(false);
  });
});

describe("html escaping", () => {
  it("escapes everything that could break out of text or attributes", () => {
    expect(esc(`<a href="x" onclick='y'>&</a>`)).toBe(
      "&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;",
    );
  });
});
