/**
 * URLs and lifetimes for June's OAuth 2.1 authorization server. Everything derives from
 * JUNE_BASE_URL and is read lazily, so importing a route module never needs the environment.
 */
import { env } from "@/env";

export const ACCESS_TOKEN_TTL_S = 60 * 60; // 1 hour
export const REFRESH_TOKEN_TTL_S = 30 * 24 * 60 * 60; // 30 days
export const CODE_TTL_S = 10 * 60; // 10 minutes, single use
/** How long the signed /authorize form stays valid. */
export const AUTHORIZE_FORM_TTL_S = 60 * 60;
/** A rotated refresh token replayed within this window is treated as a client race, not theft. */
export const REFRESH_REUSE_GRACE_S = 30;

/** Public origin, no trailing slash, e.g. https://june.kishrex.com. Also our OAuth issuer. */
export function baseUrl(): string {
  return env().JUNE_BASE_URL.replace(/\/+$/, "");
}

export function issuer(): string {
  return baseUrl();
}

/** RFC 8707 / RFC 9728 resource identifier: the exact connector URL creators paste into Claude. */
export function resourceUrl(): string {
  return `${baseUrl()}/mcp`;
}

export function resourceMetadataUrl(): string {
  return `${baseUrl()}/.well-known/oauth-protected-resource`;
}

export function endpoints() {
  const base = baseUrl();
  return {
    authorization: `${base}/authorize`,
    token: `${base}/oauth/token`,
    registration: `${base}/oauth/register`,
  };
}

/**
 * Canonical form for comparison: the URL parser lowercases scheme and host and drops a default
 * port; we also drop one trailing slash. The path stays case-sensitive.
 */
function canonical(uri: string): string | null {
  try {
    const u = new URL(uri);
    if (u.hash) return null; // RFC 8707 §2: the resource must not include a fragment
    const path = u.pathname.replace(/\/$/, "");
    return `${u.protocol}//${u.host}${path}${u.search}`;
  } catch {
    return null;
  }
}

/**
 * RFC 8707: is `resource` an identifier for this server? We accept the MCP endpoint (canonical)
 * and the bare origin, with or without one trailing slash and in any letter case of scheme/host.
 */
export function isOurResource(resource: string): boolean {
  const value = canonical(resource);
  if (!value) return false;
  return value === canonical(resourceUrl()) || value === canonical(baseUrl());
}
