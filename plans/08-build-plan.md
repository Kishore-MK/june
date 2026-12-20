# 08 · Build plan: workstreams, agent team, timeline

## Ground rules

- Everything runs in Docker (`scripts/dc …`, `docker/compose.yaml`). Nothing is installed or run on the host Mac: no node, npm or npx on the host.
- The git workflow in `plans/07-git-workflow.md` is never broken.
- Decisions come from docs (`plans/research/`). If something isn't verified, the agent checks the official docs or package source first and cites it in the PR.

## Phase 0: scaffold (orchestrator) → `chore/scaffold` → PR into dev

Next.js 16 app, the Docker runner, Postgres compose, Biome, Vitest, Drizzle schema plus the first migration, CI, hooks, the PR template, AGENTS.md, plans, and the **contracts** (`src/core/contracts.ts`) with typed stubs for every module.

## Phase 1: six workstreams in parallel

Each workstream gets one agent, one worktree, one branch and one PR into dev.
Ownership keeps merges clean: an agent edits only its own paths, and asks the orchestrator before touching anything else.

1. **`feat/auth-oauth`** (owns `src/auth/`, `app/authorize/`, `app/oauth/`, `app/.well-known/`)
   - The OAuth 2.1 server (DCR plus CIMD, PKCE S256, rotating refresh tokens) and the one-box `/authorize` page.
   - `withJuneAuth`, crypto (AES-GCM plus HMAC lookup), and creator upsert.
   - Tests: the full code flow with PKCE, bad verifier, reused code, expired token, and the dev bypass.
2. **`feat/monid-client`** (owns `src/monid/`)
   - The run client (idempotency key, maxCost, async poll, error mapping), cache and ledger.
   - The 4 endpoint adapters with fallbacks, plus `validateMonidKey`.
   - Verify parameter names with `MONID_API_KEY` from `.env.local` if present; otherwise use the public endpoint cards, and flag anything unverified in the PR.
   - Fixture tests.
3. **`feat/tools-learn`** (owns `src/mcp/`, except `src/mcp/generated`, and `src/learn/`)
   - The 5 tools (handlers as pure functions over a `ToolCtx` with injectable db and monid) plus registration with annotations.
   - The learn engine.
   - Tests: learn statistics, today bundle size < 8k characters, show idempotency, remember decisions, and an MCP client round trip against the route with the dev auth header.
4. **`feat/card-ui`** (owns `ui/`, `src/card/`, `scripts/embed-ui.mjs`)
   - The OpenUI component library and generated prompt, `draftsToOpenUI` and `validateOpenUI`.
   - The ext-apps App bridge, Renderer with toolProvider and onAction, and resource registration with Claude's `ui.domain`.
   - Tests: the generated default card parses, and the component props render.
5. **`feat/landing`** (owns `app/page.tsx`, `app/setup/`, `app/llms.txt/`, `app/privacy/`, `public/`)
   - The landing page: one button with the prefilled Claude link, plus the paste-a-sentence option.
   - An agent-readable `/setup`, `/llms.txt`, and a short privacy page.
   - Mobile-first and fast.
6. **Orchestrator:** reviews each PR as it lands, keeps `dev` green, sets up the deploy (Vercel, Neon, `june.kishrex.com`), and runs the end-to-end test in Claude.

### Contract changes

If a workstream needs a change in `src/core/contracts.ts` or `src/db/schema.ts`, it asks the orchestrator first. The orchestrator lands that change as a small `feat(core)` / `feat(db)` PR, and the others rebase onto it.

## Phase 2: integrate, deploy, verify

1. Merge order: card-ui and monid (leaf modules) → auth → tools → landing. Rebase after each merge.
2. Deploy:
   - Vercel project linked to the repo. `dev` gets preview deployments; `main` is production at `june.kishrex.com`.
   - Env vars: `DATABASE_URL` (Neon pooled), `JUNE_ENC_KEY` and `JUNE_BASE_URL`.
   - Migrations run against Neon from Docker.
3. End-to-end in Claude (web and mobile), with the owner's Monid key:
   - add with the link;
   - connect;
   - "what should I post today?";
   - card actions;
   - rule Yes/No;
   - reconnect keeps memory.
4. Fix, then a release PR `dev` → `main` (`chore(release): v0.1.0`), then verify production.

## Timeline (IST; deadline Mon Dec 21, 1:29 PM)

- Sun 08:00–10:00: scaffold PR merged, agents started.
- Sun 10:00–16:00: workstream PRs reviewed and merged.
- Sun 16:00–20:00: deploy to preview, end-to-end in Claude, fixes.
- Sun night: release v0.1.0 to production. Rehearse the demo.
- Mon 08:00–12:00: the owner records the ~1-minute demo and posts on X/LinkedIn tagging @openuidev, then submits on burnthechat.com (repo link, video, post link; select **Best Use of Monid**).

## Needed from the owner

- A Monid API key in `june/.env.local` as `MONID_API_KEY=…` (the owner pastes it; nobody prints it).
- Vercel access: either import the repo in the Vercel dashboard, add the Neon integration and the `june.kishrex.com` domain, or provide a `VERCEL_TOKEN` in `.env.local` and the orchestrator does it from Docker.
- Burn The Chat registration on burnthechat.com.
