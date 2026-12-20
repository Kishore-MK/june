# 02 · Architecture and harness design

Every decision cites a fact from `plans/research/`. Facts are kept separate from our own inferences.

## Shape

```
Creator ──▶ Claude.ai (host model runs the agent loop on the creator's plan)
              │  Streamable HTTP + OAuth bearer
              ▼
        june.kishrex.com/mcp   (Next.js 16 route, mcp-handler 2.6, MCP SDK v2)
              │                      │                         │
              ▼                      ▼                         ▼
        Neon Postgres          Monid /v1/run             ui://june/card.html
        (memory, OAuth,        (creator's own key:       (MCP App: OpenUI renderer,
         cache, ledger)         X + Instagram data)       ext-apps App bridge)
```

## Why this shape (facts → decision)

- **The host runs the loop.** In a connector, Claude.ai owns caching, compaction and the loop. Our levers are tool definitions, tool results, MCP Apps and server-side state (research/01: "Implications"). → We build a **harness made of tools plus state**, not our own agent loop. No server-side model calls, so the owner pays $0 for inference.
- **Workflow-shaped tools, few of them.** Anthropic: "build fewer tools around workflows", return high-signal fields, give actionable errors, use annotations (research/01, _Writing tools for agents_). OpenAI: keep the tool list small, stable and in a consistent order, because changes break caches (research/02, _Unrolling the Codex agent loop_). → **5 tools**, `june_*` names, stable definitions (plans/03).
- **Results are small.** claude.ai drops results over ~150k characters and allows 240 s per call (research/01). ChatGPT reads `structuredContent` word for word, so it should be concise, and `_meta` goes to the widget only (research/02). → Results target under 8k characters, and bulky card data goes in `_meta`.
- **Memory lives on our server.** The Anthropic memory tool runs client-side on `/v1/messages`, so it doesn't apply inside Claude.ai, and connectors can't use Claude's own memory (research/04). Anthropic's memory post says to store verified rules, inject a small note set plus an index each session, and that long instruction files lower adherence (research/01). LangChain says to scope memory per user and treat memory as data, not instructions (research/03). → Postgres holds a small typed **voice profile** plus a short list of **active rules**, injected by `june_today` on every visit. Raw history stays in tables and is summarized.
- **No mem0.** mem0 needs its own LLM and embedder (we'd pay or the creator would need a key), and its add-only extraction doesn't resolve contradictions (research/04). Our data is structured: profile, versioned rules, snapshots, drafts. → Plain Postgres with JSONB. Upserts use `INSERT … ON CONFLICT` and are atomic (research/04).
- **No sandbox.** Sandboxes exist to run model-written code, and June never does that (research/05). We borrow OpenSandbox's credential-vault idea: the Monid key is encrypted at rest and never shown to the model.
- **One server for Claude and ChatGPT.** Both implement the MCP Apps standard (`text/html;profile=mcp-app`, `_meta.ui.resourceUri`, `ui/*` bridge) (research/02, research/06). → Build to the standard and treat `window.openai` as an optional extra.
- **OAuth, not a raw API key header.** Claude supports `static_headers`, but ChatGPT doesn't support custom API keys and its directory forbids them (research/02). With OAuth, Claude discovers the auth page automatically and opens our one-box page. → We run a small OAuth 2.1 authorization server (PKCE S256, DCR plus CIMD) and the Monid key goes in our page's box (plans/05).
- **Hosting on Vercel.** kishrex.com's DNS is on Vercel (ns1/ns2.vercel-dns.com, checked with `dig` today). mcp-handler is Vercel Labs' adapter for Next.js route handlers and serves both the 2026-07-28 spec and 2025-era Streamable HTTP (npm README, read today). Neon has a free tier with scale-to-zero, 1 GB, and no weekly pause (research/04).

## Harness parts (how June "thinks" without its own model)

1. **Rules (memory):** voice profile plus active rules, returned by `june_today` and short enough to stay effective.
2. **Senses:** Monid data for the creator's posts (with metrics) and niche trends, cached for 1 hour.
3. **Learner:** `src/learn`, deterministic statistics (lift against the creator's median, minimum evidence). At most one new observation per visit (the LangChain persistent-agent pattern of no more than one unsolicited offer in 24 h, research/03).
4. **Writer:** the host model writes the drafts and the rule wording.
5. **Critic and gate:** `june_show` validates drafts against schemas (X ≤ 280 chars, and so on) and validates any custom OpenUI layout, returning fixable errors. The creator taps every post themselves.
6. **Feedback:** card taps (`june_mark`), Yes/No on rules (`june_remember`), and posted-draft matching against fresh post snapshots.

## Stack (versions checked on npm 2026-12-20)

next 16.5.3 · react 19.3.1 · mcp-handler 2.6.0 · @modelcontextprotocol/server 2.6.0 · @modelcontextprotocol/ext-apps 2.2.0 · @openuidev/react-lang 1.3.1 · @openuidev/react-ui 0.20.7 · @openuidev/lang-core 1.3.1 · drizzle-orm 0.45.4 · postgres 4.3.0 · zod 4.6.7 · vite 8.4.4 + vite-plugin-singlefile 2.3.4 · vitest 5.1.2 · biome 2.6.11 · TypeScript 6.0.3 (TS 7 skipped: unknown Next.js support).

## Repo layout

```
app/                Next.js routes: / (landing), /setup, /llms.txt, /mcp, /authorize, /oauth/*, /.well-known/*
src/core/           contracts.ts: shared zod schemas and types (one PR at a time)
src/db/             schema.ts, client.ts; queries live with the workstream that owns the table
src/auth/           OAuth server, token verification, crypto
src/monid/          Monid client, endpoint adapters, cache, ledger
src/learn/          statistics and the observation engine
src/mcp/            tool registration and handlers
src/card/           OpenUI Lang generation/validation, card resource registration
ui/                 MCP App view (Vite single-file build → embedded by scripts/embed-ui.mjs)
drizzle/            SQL migrations
docker/, scripts/   local Postgres and the Docker runner (scripts/dc)
plans/              this plan and the research notes with citations
```

## Open risks (unverified, tested early)

- Whether Claude sends `tool-input-partial` for streaming (unverified, research/06). The card works without it.
- Clipboard access inside the sandboxed iframe for "Copy for IG". Fallback: a select-all text box.
- The maximum `ui://` HTML size each host accepts (undocumented). Keep the bundle lean and avoid the 3 MB browser-bundle.
- Monid input parameter names per endpoint (inspect needs a key). Verify them with the owner's key before wiring.
