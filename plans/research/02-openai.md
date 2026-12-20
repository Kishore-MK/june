# Research: OpenAI / ChatGPT (fetched 2026-12-20 by research agent)

## Apps SDK UI / bridge
- UI = ui:// resource, mimeType text/html;profile=mcp-app, linked via _meta.ui.resourceUri (openai/outputTemplate = compat alias); resource URI acts as cache key. https://developers.openai.com/apps-sdk/build/chatgpt-ui
- structuredContent: model + widget (must match outputSchema); content: model + widget; _meta: widget only. Keep structuredContent concise. https://developers.openai.com/apps-sdk/reference
- Bridge = MCP Apps standard JSON-RPC over postMessage: ui/initialize, ui/notifications/tool-input, ui/notifications/tool-result, tools/call, ui/message, ui/update-model-context. window.openai only for extras (feature-detect).
- window.openai: widgetState/setWidgetState, callTool, sendFollowUpMessage, requestDisplayMode, requestModal, uploadFile, openExternal, notifyIntrinsicHeight, theme/displayMode/maxHeight/locale.
- Widget state is per widget, not durable; durable state on our server. https://developers.openai.com/apps-sdk/build/state-management
- Display: inline / fullscreen / pip; inline card <=2 actions, no tabs/deep nav/nested scroll; carousel 3-8; no custom fonts/colors. https://developers.openai.com/apps-sdk/concepts/ui-guidelines
- CSP in _meta.ui.csp (connectDomains, resourceDomains, frameDomains); ui.domain required for submission.

## Who can add custom MCP
- Help center: Business and Enterprise/Edu on web; web only; Developer Mode no longer needed; Business: admins/owners create. https://help.openai.com/en/articles/12584461
- Forum (2026-10-01, Plugins team): Dev Mode requirement removed, "all eligible users" (undefined). Forum reports: personal Pro needed Dev Mode; Plus/Go/Free requesting access. NOT OFFICIAL.
- Transports SSE + streaming HTTP; auth OAuth (static creds, CIMD, DCR), none, or mixed per tool; write tools confirm unless readOnlyHint; first 512 chars of server instructions must stand alone. https://developers.openai.com/api/docs/guides/developer-mode
- OAuth 2.1 + PKCE S256, RFC 9728 protected resource metadata, CIMD preferred; ChatGPT does NOT support custom API keys; securitySchemes per tool. https://developers.openai.com/apps-sdk/build/auth
- Directory submission: verification, one MCP server per plugin, public submissions don't support API keys / fixed bearer tokens, test account without MFA, per-country availability. https://developers.openai.com/apps-sdk/deploy/submission
- Guidelines: must not collect API keys, MFA codes, passwords; no trial/demo apps; desktop + mobile; extra sign-up step rejected. https://developers.openai.com/apps-sdk/app-submission-guidelines
- Published apps available to Free/Go/Plus/Pro (ex EEA/CH/UK at launch). https://openai.com/index/introducing-apps-in-chatgpt/
- No documented prefilled install link for custom MCP.

## Harness guidance
- Harness engineering (2026-02-11): AGENTS.md ~100 lines as table of contents; repo docs = system of record; linters enforce; background agents clean drift. https://openai.com/index/harness-engineering/
- Unrolling the Codex agent loop: append-only for cache hits; tool list changes / inconsistent MCP tool order break cache; /responses/compact. https://openai.com/index/unrolling-the-codex-agent-loop/
- Agents SDK: agents, tools, handoffs, guardrails, sessions (SQLite/Postgres/Redis...), tracing; guardrail caveats. https://openai.github.io/openai-agents-python/

## Limits
- No official numbers; forum: tool defs total < 5000 tokens; responses truncated to tool budget (unofficial).

## Implications (agent inference)
- Build to MCP Apps standard -> one server for Claude + ChatGPT.
- "Paste key in a box" violates ChatGPT directory rules -> use OAuth (CIMD/DCR); ideally Monid OAuth.
- Start with Claude; ChatGPT later via directory listing.
- Durable state in Postgres; small structuredContent, bulky widget data in _meta.
- Small, stable, consistently ordered tool set; short descriptions; key instructions in first 512 chars.
- Inline card for quick approvals (<=2 actions), fullscreen for dashboard; mobile must work.
