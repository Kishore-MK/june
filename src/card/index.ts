/**
 * Card workstream (feat/card-ui) owns this folder and ui/. See plans/03-tools-and-ui.md.
 * Server-side half of the MCP App: OpenUI Lang generation/validation and the ui:// resource.
 */
import type { CardMeta } from "@/core/contracts";

/** Deterministic OpenUI Lang for the default "3 posts" card, built from our component library. */
export function draftsToOpenUI(_meta: Omit<CardMeta, "openui">): string {
  throw new Error("TODO(feat/card-ui): implement draftsToOpenUI");
}

/** Parses OpenUI Lang against our library. Returns readable errors the model can fix. */
export function validateOpenUI(_code: string): { ok: true } | { ok: false; errors: string[] } {
  throw new Error("TODO(feat/card-ui): implement validateOpenUI");
}

/** The OpenUI prompt for our library (generated at build time), returned by june_ui_guide. */
export function uiGuide(): string {
  throw new Error("TODO(feat/card-ui): implement uiGuide");
}

/** _meta for tools that render the card: ui.resourceUri, CSP and Claude's sandbox domain. */
export function cardToolMeta(): Record<string, unknown> {
  throw new Error("TODO(feat/card-ui): implement cardToolMeta");
}

/** Registers the ui://june/card.html resource (text/html;profile=mcp-app) on the MCP server. */
export function registerCardResource(_server: unknown): void {
  // TODO(feat/card-ui): register the resource with @modelcontextprotocol/ext-apps/server.
}
