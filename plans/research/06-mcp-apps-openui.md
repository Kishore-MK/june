# Research: MCP Apps + OpenUI (cloned/fetched 2026-12-20 by research agent)
Clones in /private/tmp/claude-501/s/790848829394/scratchpad/dl/: ext-apps (26ea01c, 2026-12-17), openui (5aee5a8, 2026-12-19), skybridge (826ab29, 2026-12-15).

## MCP Apps spec + SDK (ext-apps/specification/2026-01-26/apps.mdx)
- Extension id io.modelcontextprotocol/ui; UI = ui:// resource, mimeType MUST be text/html;profile=mcp-app; full HTML5 doc as text or base64 blob.
- Tool links UI via _meta.ui.resourceUri (flat _meta["ui/resourceUri"] deprecated). visibility ["model","app"] default; ["app"] hides from model, view can still call.
- CSP in _meta.ui.csp (connectDomains, resourceDomains, frameDomains, baseUriDomains); default when omitted: default-src 'none'; script-src 'self' 'unsafe-inline'; connect-src 'none' -> inline single-file bundle works.
- Sandbox iframe, separate origin, allow-scripts allow-same-origin (draft spec).
- View -> host: tools/call (app.callServerTool), resources/read, ui/message (app.sendMessage), ui/update-model-context (overwrites; used next turn), ui/request-display-mode (inline/fullscreen/pip), ui/open-link, ui/notifications/size-changed (autoResize). ext-apps/src/app.ts:1573
- Host -> view: ui/notifications/tool-input-partial (optional, healed partial JSON), tool-input, tool-result, tool-cancelled, host-context-changed.
- Draft-only: ui/set-view-state, ui/download-file, app-registered tools, sampling/createMessage from view.
- Quickstart: vite-plugin-singlefile; server registerAppTool / registerAppResource with RESOURCE_MIME_TYPE. ext-apps/docs/quickstart.md
- Hosts: Claude web, Claude Desktop, ChatGPT, VS Code Copilot, M365 Copilot, Goose, Cursor. NOT Claude Code. (modelcontextprotocol client-matrix.mdx)
- Claude: ui.domain = first 32 hex of sha256(exact connector URL) + .claudemcpcontent.com; results >~150k chars go to sandbox and app never loads; sendMessage <=8,000 chars, user action, 60 s promise timeout; fullscreen needs recent click; preferredDisplayMode extension.
- ChatGPT: reads _meta.ui.resourceUri (openai/outputTemplate alias); maps tools/call -> callTool, ui/message -> sendFollowUpMessage; supports ui/update-model-context; page doesn't mention tool-input-partial or display-mode requests; sandbox origin mcp-endpoint-<hash>.web-sandbox.oaiusercontent.com. https://developers.openai.com/apps-sdk/mcp-apps-in-chatgpt/

## Skybridge OpenUI example (MIT, alpic-ai/skybridge examples/openui-generative-ui)
- library.tsx builds openuiLibrary.prompt({...openuiPromptOptions, additionalRules, examples}).
- Tools: get-openui-prompt (returns prompt text), render({code}) linked to view, returns "rendered successfully". No server LLM call.
- View: useToolInfo().input.code -> <Renderer library response={code} isStreaming={false} onError>.
- Streaming via ontoolinputpartial/ontoolinput (packages/core/src/web/bridges/mcp-app/bridge.ts:62-68).
- No onAction / toolProvider -> buttons, Query, Mutation inert.
- Pins old versions (react-lang ^0.2.6, react-ui 0.11.8); current react-lang 1.3.1, react-ui 0.20.7.

## OpenUI core
- defineComponent({name, description, props: z.object, component}) + createLibrary({root, components, actions, functions, componentGroups}); props key order = positional arg order. docs/content/docs/openui-lang/defining-components.mdx
- npx @openuidev/cli generate ./src/library.ts --out prompt.txt (+ prompt.spec.json); generateSystemPrompt({library: spec, promptOptions}) from @openuidev/lang-core (no React).
- Renderer props: response, library, isStreaming, onAction, onStateUpdate, initialState, toolProvider, onError; reparses per chunk.
- toolProvider = any {callTool({name, arguments})} returning MCP result (structuredContent preferred) -> {callTool: p => app.callServerTool(p)} fits. packages/lang-core/src/runtime/mcp.ts:40
- Actions: @ToAssistant -> continue_conversation event; @OpenUrl -> open_url; custom @Name events; renderer runs @Set/@Reset/@Run; Query("tool", args, default, refreshSec) reactive; Mutation via @Run.
- createStreamingParser(library.toJSONSchema(), library.root).set(fullText, complete).
- @openuidev/browser-bundle IIFE ~3.2 MB raw / 900 KB gz + 320 KB CSS, chat library only.
- No official OpenUI MCP App example; OpenUI blog (2026-10-03) "mcp-apps-put-the-interface-at-the-wrong-level": host didn't reliably call tool, server needed 2nd LLM call, server lost context.

## Proposed rendering flow (agent inference)
1. Own library (or openuiLibrary); openui generate at build time -> prompt + spec.
2. Read-only get_ui_guide tool returns prompt (Skybridge pattern).
3. render_ui({code}) with _meta.ui.resourceUri; server validates with createParser, returns isError + hints; keep result small.
4. Single-file HTML via vite-plugin-singlefile; Claude ui.domain; minimal CSP.
5. ontoolinputpartial -> isStreaming render; ontoolinput -> final.
6. toolProvider -> app.callServerTool; data tools visibility ["app"].
7. onAction: continue_conversation -> updateModelContext + sendMessage; open_url -> openLink.
8. onError -> updateModelContext with errors; availableDisplayModes inline+fullscreen.

## Not verified
- Whether Claude/ChatGPT actually send tool-input-partial; ChatGPT display-mode requests; max ui:// HTML size; Skybridge example on OpenUI 1.x; openuiLibrary prompt token size.
