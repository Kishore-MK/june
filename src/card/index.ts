/**
 * Card workstream (feat/card-ui) owns this folder and ui/. See plans/03-tools-and-ui.md.
 * Server-side half of the MCP App: OpenUI Lang generation/validation, the june_ui_guide prompt,
 * tool/resource `_meta`, and the ui://june/card.html resource. No React imports.
 *
 * Where `_meta.ui` fields go (ext-apps 2.2.0 spec.types.d.ts + Claude's MCP Apps docs):
 * - tool `_meta.ui`: only `resourceUri` (and `visibility`). Hosts ignore `csp` there.
 * - resource content item `_meta.ui` (resources/read): `csp`, `prefersBorder`, `permissions`,
 *   `availableDisplayModes`.
 * - No `domain`: Claude needs it only for a card that runs its own OAuth or calls a CORS-allowlisted
 *   API (claude.com/docs/connectors/building/mcp-apps/getting-started#set-ui-domain-for-claude), and
 *   a value that differs from the connector URL Claude stored makes the card fail with "Unable to
 *   reach" (anthropics/claude-ai-mcp#165). The card talks only to Claude, so it is left out.
 */
import { RESOURCE_MIME_TYPE, registerAppResource } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { CARD_RESOURCE_URI } from "@/core/contracts";
import { HIGGSFIELD_MEDIA_DOMAINS } from "@/reels/higgsfield";
import { JUNE_UI_PROMPT } from "./generated/openui";

export { type CardContent, draftsToOpenUI } from "./openui-lang";
export { type OpenUIValidation, parseOpenUI, validateOpenUI } from "./validate";

/** The OpenUI prompt for our library (generated from ui/src/library.tsx), returned by june_ui_guide. */
export function uiGuide(): string {
  return JUNE_UI_PROMPT;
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
  prefersBorder: boolean;
  permissions: { clipboardWrite: Record<string, never> };
  availableDisplayModes: ("inline" | "fullscreen")[];
}

/**
 * `_meta` of the card resource (listing and resources/read content item).
 * CSP stays minimal: no connectDomains, since all data goes through app.callServerTool. Resource
 * origins are Claude's font host and the Higgsfield media origins (src/reels/higgsfield.ts), so
 * made images and clips show as thumbnails.
 */
export function cardResourceMeta(): { ui: CardResourceUiMeta } {
  return {
    ui: {
      csp: { resourceDomains: [HOST_FONT_ORIGIN, ...HIGGSFIELD_MEDIA_DOMAINS] },
      prefersBorder: false,
      permissions: { clipboardWrite: {} },
      availableDisplayModes: ["inline", "fullscreen"],
    },
  };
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
