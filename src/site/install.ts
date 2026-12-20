import { connectorUrl } from "@/env";

/** Production home of June. Used only when JUNE_BASE_URL is missing or not a valid http(s) URL. */
export const FALLBACK_BASE_URL = "https://june.kishrex.com";

/** The name Claude shows for the connector in the Add dialog. */
export const CONNECTOR_NAME = "June";

/** Claude's official page for adding a custom connector (prefill only; the user still taps Add). */
const CLAUDE_CONNECTORS_URL = "https://claude.ai/customize/connectors";

/** Trim and drop trailing slashes. Returns undefined unless the value is an absolute http(s) URL. */
export function normalizeBaseUrl(raw: string | undefined): string | undefined {
  const value = raw?.trim().replace(/\/+$/, "");
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  } catch {
    return undefined;
  }
  return value;
}

/**
 * The connector URL of the deployment serving this request.
 * Uses `connectorUrl()` from src/env.ts. When the full server env does not validate (for example
 * DATABASE_URL is missing during a static build), it reads JUNE_BASE_URL directly and finally falls
 * back to the production URL, so public pages always render.
 */
export function siteConnectorUrl(): string {
  try {
    return connectorUrl();
  } catch {
    return `${normalizeBaseUrl(process.env.JUNE_BASE_URL) ?? FALLBACK_BASE_URL}/mcp`;
  }
}

/** The public base URL (no trailing slash), derived from the connector URL so both always agree. */
export function siteBaseUrl(): string {
  return siteConnectorUrl().replace(/\/+mcp$/, "");
}

/**
 * Claude's prefilled "Add custom connector" link.
 * Documented format: https://claude.com/docs/connectors/building/directory-vs-custom.md
 */
export function claudeInstallLink(connector: string, name: string = CONNECTOR_NAME): string {
  return (
    `${CLAUDE_CONNECTORS_URL}?modal=add-custom-connector` +
    `&connectorName=${encodeURIComponent(name)}` +
    `&connectorUrl=${encodeURIComponent(connector)}`
  );
}

/** The sentence a creator can paste into Claude instead of tapping the button. */
export function setupSentence(baseUrl: string): string {
  return `Set me up with June: ${baseUrl}/setup`;
}

export type SiteLinks = {
  baseUrl: string;
  connectorUrl: string;
  installLink: string;
  setupUrl: string;
  setupSentence: string;
};

/** Every public link, computed from the current environment. Call it at request time. */
export function siteLinks(): SiteLinks {
  const connector = siteConnectorUrl();
  const baseUrl = connector.replace(/\/+mcp$/, "");
  return {
    baseUrl,
    connectorUrl: connector,
    installLink: claudeInstallLink(connector),
    setupUrl: `${baseUrl}/setup`,
    setupSentence: setupSentence(baseUrl),
  };
}
