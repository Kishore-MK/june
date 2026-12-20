/**
 * Card workstream (feat/card-ui) owns this folder and ui/. See plans/03-tools-and-ui.md.
 * Server-side half of the MCP App: OpenUI Lang generation/validation, the june_ui_guide prompt,
 * tool/resource `_meta`, and the ui://june/card.html resource. No React imports.
 *
 * Where `_meta.ui` fields go (ext-apps 2.2.0 spec.types.d.ts + Claude's MCP Apps docs):
 * - tool `_meta.ui`: only `resourceUri` (and `visibility`). Hosts ignore `csp` there.
 * - resource content item `_meta.ui` (resources/read): `csp`, `domain`, `prefersBorder`,
 *   `permissions`, `availableDisplayModes`. Claude reads `domain` from that content item.
 */
import { createHash } from "node:crypto";
import { RESOURCE_MIME_TYPE, registerAppResource } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { CARD_RESOURCE_URI } from "@/core/contracts";
import { connectorUrl } from "@/env";
import { JUNE_UI_PROMPT } from "./generated/openui";

export { type CardContent, draftsToOpenUI } from "./openui-lang";
export { type OpenUIValidation, parseOpenUI, validateOpenUI } from "./validate";

/** The OpenUI prompt for our library (generated from ui/src/library.tsx), returned by june_ui_guide. */
export function uiGuide(): string {
  return JUNE_UI_PROMPT;
}

/**
 * Claude's sandbox origin for the card: first 32 hex chars of sha256(exact connector URL) +
 * ".claudemcpcontent.com". https://claude.com/docs/connectors/building/mcp-apps/getting-started
 */
export function claudeSandboxDomain(serverUrl: string): string {
  const hash = createHash("sha256").update(serverUrl).digest("hex").slice(0, 32);
  return `${hash}.claudemcpcontent.com`;
}

/** Claude serves Anthropic Sans for applyHostFonts from here (transparent-theming docs). */
export const HOST_FONT_ORIGIN = "https://assets.claude.ai";

/** _meta for tools that render the card (june_show): links the tool to ui://june/card.html. */
export function cardToolMeta(): { ui: { resourceUri: string }; "ui/resourceUri": string } {
  // The flat key is the deprecated alias registerAppTool also writes, for older hosts.
  return { ui: { resourceUri: CARD_RESOURCE_URI }, "ui/resourceUri": CARD_RESOURCE_URI };
}

export interface CardResourceUiMeta {
  csp: { resourceDomains: string[] };
  domain?: string;
  prefersBorder: boolean;
  permissions: { clipboardWrite: Record<string, never> };
  availableDisplayModes: ("inline" | "fullscreen")[];
}

/**
 * `_meta` of the card resource (listing and resources/read content item).
 * CSP stays minimal: no connectDomains, since all data goes through app.callServerTool; the only
 * resource origin is Claude's font host. `domain` is omitted when the connector URL is unknown
 * (e.g. env not configured in a unit test), which makes Claude fall back to its default origin.
 */
export function cardResourceMeta(serverUrl: string | null = safeConnectorUrl()): {
  ui: CardResourceUiMeta;
} {
  return {
    ui: {
      csp: { resourceDomains: [HOST_FONT_ORIGIN] },
      ...(serverUrl ? { domain: claudeSandboxDomain(serverUrl) } : {}),
      prefersBorder: false,
      permissions: { clipboardWrite: {} },
      availableDisplayModes: ["inline", "fullscreen"],
    },
  };
}

function safeConnectorUrl(): string | null {
  try {
    return connectorUrl();
  } catch {
    return null;
  }
}

/**
 * The card HTML, embedded at build time by scripts/embed-ui.mjs (npm run build:ui).
 * Imported lazily: typecheck and tests run on a clean checkout without the generated file
 * (src/card/card-html.d.ts types it), and `npm run build` always runs build:ui before next build.
 */
export async function loadCardHtml(): Promise<string> {
  try {
    const mod = await import("@/mcp/generated/card-html");
    return mod.CARD_HTML;
  } catch {
    console.warn(
      "[june] src/mcp/generated/card-html.ts is missing. Run: scripts/dc npm run build:ui",
    );
    return MISSING_CARD_HTML;
  }
}

const MISSING_CARD_HTML =
  '<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light dark"></head>' +
  '<body style="font-family:system-ui;padding:16px">The June card is not built yet. Run npm run build:ui.</body></html>';

/** Registers the ui://june/card.html resource (text/html;profile=mcp-app) on the MCP server. */
export function registerCardResource(server: Pick<McpServer, "registerResource">): void {
  registerAppResource(
    server,
    "June card",
    CARD_RESOURCE_URI,
    {
      title: "June card",
      description: "Interactive card with today's post ideas, built with OpenUI.",
      _meta: cardResourceMeta(),
    },
    async () => ({
      contents: [
        {
          uri: CARD_RESOURCE_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: await loadCardHtml(),
          _meta: cardResourceMeta(),
        },
      ],
    }),
  );
}
