# Research: Anthropic docs (fetched 2026-12-20 by research agent)

## Tool use
- Tool fields: name (^[a-zA-Z0-9_-]{1,128}$), description, input_schema; optional input_examples, cache_control, strict, defer_loading, allowed_callers. https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools
- Descriptions should be extremely detailed (3-4+ sentences: what, when, params, caveats); consolidate related ops; namespace names (service_action); return high-signal fields. (same)
- tool_choice auto/any/tool/none; forced use (any/tool) returns 400 on Opus 5.5, Sonnet 5.5, Fable 5.1/5.2. (same)
- strict: true guarantees schema-valid inputs. https://platform.claude.com/docs/en/agents-and-tools/tool-use/strict-tool-use
- stop_reason "tool_use" + tool_use blocks; reply with tool_result blocks (tool_use_id). https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview
- Parallel tool use: all results in one user message before text; disable_parallel_tool_use. https://platform.claude.com/docs/en/agents-and-tools/tool-use/parallel-tool-use
- Tool-use system prompt overhead 286 tokens (Opus/Sonnet/Haiku 5.5) + definitions/calls/results.
- "Writing tools for agents": fewer workflow-shaped tools, natural-language identifiers, response_format concise/detailed, pagination/filtering/truncation, actionable errors, MCP annotations; Claude Code caps tool responses at 25k tokens. https://www.anthropic.com/engineering/writing-tools-for-agents

## Prompt caching
- Prefix order tools -> system -> messages; automatic top-level cache_control or up to 4 breakpoints. https://platform.claude.com/docs/en/build-with-claude/prompt-caching
- TTL 5m default (refreshed on hit) or 1h; write 1.25x (5m) / 2x (1h); read 0.1x; 20-block lookback.
- Min cacheable: 512 tokens Opus/Sonnet/Haiku 5.5; 1,024 Sonnet 5; 4,096 Haiku 4.5.
- Invalidation: tool definition change invalidates all; web search/citations toggle invalidates system+messages; tool_choice/images invalidate messages; needs 100% identical prefix.
- Blog: static content first, updates as messages, don't switch models mid-session. https://claude.com/blog/harnessing-claudes-intelligence

## Harness / context engineering
- Building effective agents: workflows vs agents; prompt chaining, routing, parallelization, orchestrator-workers, evaluator-optimizer; start simple; poka-yoke tools. https://www.anthropic.com/engineering/building-effective-agents
- Effective context engineering: context rot; right-altitude prompts; minimal non-overlapping tools; just-in-time retrieval; compaction, structured notes, subagents; compaction can lose subtle context. https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
- Effective harnesses for long-running agents: initializer + coding sessions; progress file, JSON feature list, init.sh, git commits; one feature at a time, end-to-end verification. https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents
- Harness design for long-running apps (Mar 24 2026): planner/generator/evaluator, sprint contracts, file handoffs; newer models remove scaffolding; full harness ~20x cost. https://www.anthropic.com/engineering/harness-design-long-running-apps
- Components of agent memory (Nov 6 2026): store verified rules/strategies not state; inject a small note set + index each session; wiki+search 61% vs search 53%; offline "dreaming" consolidation; failure modes: trusted wrong notes, over-logging, parallel writers overwrite, long instruction files lower adherence. https://www.anthropic.com/engineering/components-of-agent-memory

## Memory tool / context editing / compaction
- memory_20250818: client-side /memories commands (view/create/str_replace/insert/delete/rename); system prompt "ALWAYS VIEW YOUR MEMORY DIRECTORY... ASSUME INTERRUPTION"; guard path traversal; view truncates >16k chars. https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool
- Context editing beta (context-management-2025-06-27): clear_tool_uses_20250919 (trigger 100k, keep 3), clear_thinking_20251015; clearing breaks cache. https://platform.claude.com/docs/en/build-with-claude/context-editing
- Compaction (beta compact-2026-09-04), server-side summary. https://platform.claude.com/docs/en/build-with-claude/compaction

## Claude custom connectors + MCP Apps
- Streamable HTTP (SSE legacy). No sampling, no resource subscriptions; elicitation form/URL only on spec 2026-07-28. https://claude.com/docs/connectors/building
- Tool results ~150,000 chars max, 240 s timeout per call on claude.ai/Desktop. (same)
- Auth types: oauth_dcr, oauth_cimd, oauth_anthropic_creds, custom_connection, static_headers (API key entered once in add dialog; all plans; shared per org on Team/Enterprise), none. Callback https://claude.ai/api/mcp/auth_callback; auth endpoints 10 s, refresh 30 s. https://claude.com/docs/connectors/building/authentication
- All plans; Free = 1 custom connector; Team/Enterprise Owner adds. Up to 4 request headers; auth settings not editable after add. https://claude.com/docs/connectors/custom/add-unlisted.md
- Install link: https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=NAME&connectorUrl=ENCODED_URL (prefill only; user confirms). Custom connectors are never suggested in chat. https://claude.com/docs/connectors/building/directory-vs-custom.md
- Review criteria: every tool needs title + readOnlyHint or destructiveHint; names <=64 chars; separate read/write tools; directory connectors must not query Claude memory/chat history. https://claude.com/docs/connectors/building/review-criteria.md
- Per-tool Always allow / Needs approval (default) / Blocked. https://claude.com/docs/connectors/interactive.md
- MCP App: ui:// resource, mimeType text/html;profile=mcp-app, tool _meta.ui.resourceUri; view reads structuredContent; external origins blocked unless in _meta.ui.csp; ui.domain = first 32 hex of SHA-256(server URL) + .claudemcpcontent.com; web/desktop/iOS/Android. https://claude.com/docs/connectors/building/mcp-apps/getting-started , https://claude.com/docs/connectors/building/mcp-apps/design-guidelines.md
- Side panel, entry points, app tools, embedded sites need org access + unified chat/Cowork experience.
- Display modes inline/fullscreen; preferredDisplayMode; requestDisplayMode needs user gesture; each tool call = new view. https://claude.com/docs/connectors/building/mcp-apps/display-modes.md
- App tools: 64/view, 45 s, 100k chars; view's app.callServerTool skips approval prompt. https://claude.com/docs/connectors/building/mcp-apps/app-tools.md
- Entry points: _meta["openai/ui"].entrypoints [{type:"global"}] -> Artifacts page, pinnable (custom + Verified). https://claude.com/docs/connectors/building/mcp-apps/entry-points.md
- app.sendMessage <=8,000 chars, needs user consent. https://claude.com/docs/connectors/building/mcp-apps/send-messages.md
- Elicitation forms must NEVER ask for secrets (API keys); use a URL/link instead; ~90 s, <=64 fields. https://claude.com/docs/connectors/building/elicitation.md

## Not verified
- Max number of server tools per connector; any Dec 2026 Anthropic harness post; whether claude.ai uses caching/compaction internally for connector tools.
