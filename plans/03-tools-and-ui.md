# 03 · MCP tools and the June card (OpenUI MCP App)

Contracts live in `src/core/contracts.ts`. The rules below come from research/01, research/02 and research/06.

## Tool rules

- Names are `june_*`, at most 64 characters. Each tool has a `title`, annotations (`readOnlyHint` / `destructiveHint` / `idempotentHint`), and a description of 3–4 sentences covering what it does, when to use it, and caveats (Anthropic define-tools guidance).
- Inputs and outputs are zod schemas (`inputSchema` / `outputSchema` take full Standard Schema objects in SDK v2). Return `structuredContent` (concise; the model reads it) and a one-line `content` text. Card data goes in `_meta` (widget-only).
- Errors return `isError: true` with a sentence that says how to fix the call (Anthropic: actionable errors).
- Tool definitions and their order stay stable: changes break prompt caches and make the user re-approve tools.
- The server instructions' first 512 characters must make sense on their own (OpenAI developer-mode guidance). See `SERVER_INSTRUCTIONS`.

## The tools

### `june_today` (read-only)

- When: the creator asks what to post, for ideas, how their posts did, or says "hi June".
- Does:
  1. Loads the creator, voice and active rules.
  2. Fetches the creator's X and Instagram posts in parallel through Monid (1-hour cache, upserted into `posts`), plus trends for their voice keywords and hashtags.
  3. Computes the median, `vsMedian`, at most one `observation`, and `postedFromJune` (draft↔post matching).
- Returns: `TodayOutput`. When `needsVoice` is true, `next` tells the model to write a `VoiceProfile` from `recent` and save it with `june_remember` before drafting.
- Degrades gracefully: when a platform fails, it still returns everything else plus a `warnings[]` entry. It never throws on a single missing handle.
- Budget: well under $0.01 of the creator's Monid credit per call (plans/06).

### `june_show` (renders the card)

- When: right after `june_today`, with 3 drafts. Also after "spicier"/"shorter" requests, with the new drafts.
- Input: `ShowInput`, which is 1–3 `DraftInput`s, an optional `ruleProposal` (from `observation`), and an optional `layout` in OpenUI Lang (see `june_ui_guide`).
- Does:
  1. Stores the drafts. `idemKey` dedupes them, so showing the same draft twice is one row.
  2. Builds the OpenUI Lang. If `layout` is valid it's used; otherwise `draftsToOpenUI` makes the default card. Parse errors go back in `layoutErrors` so the model can fix them.
- `_meta.ui.resourceUri = ui://june/card.html`, and the result's `_meta` carries `CardMeta`.
- Annotations: `readOnlyHint: true`. It only records drafts in June's own log and changes nothing outside June, so it doesn't trigger a confirmation on every render. This judgement call is documented here.

### `june_remember` (write, not destructive, idempotent)

- When:
  - saving the first voice profile;
  - the creator accepts or rejects a rule (in chat or with the card's Yes/No);
  - removing a rule;
  - fixing handles.
- Input: `RememberInput` (discriminated on `kind`).
- Rules have one decision per `observationKey`, enforced by a unique index, so a rejected pattern never comes back.
- The card calls it through `app.callServerTool`, which skips the approval prompt (research/01, app tools).

### `june_mark` (app-only: `visibility: ["app"]`)

- The card reports taps: `opened_x`, `copied_ig`, `killed`. The model never sees or calls this tool (research/06).

### `june_ui_guide` (read-only)

- When: the creator asks for a different view ("show these as a week plan", "compare my last 5 posts").
- Returns: the OpenUI prompt for **our** component library, generated at build time with `@openuidev/cli` / `generateSystemPrompt`. The model then passes `layout` to `june_show`. This is the Skybridge pattern (research/06) with our own library and real actions.

## The card (MCP App)

- **Resource:** `ui://june/card.html`, `text/html;profile=mcp-app`, one HTML file built with `vite-plugin-singlefile` (as in the ext-apps quickstart) and embedded at build time.
- **Claude specifics:**
  - No `_meta.ui.domain`. Claude needs it only for a card with its own OAuth or CORS-allowlisted API calls, and a value that differs from the connector URL Claude stored makes the card fail with "Unable to reach" (seen live on 2026-12-21; anthropics/claude-ai-mcp#165). The card talks only to Claude.
  - Where the metadata lives (as built in PR #8, following the ext-apps types and Claude docs): the **tool** `_meta` carries only `ui.resourceUri` (`cardToolMeta()`). CSP, `prefersBorder`, the `clipboardWrite` permission and `availableDisplayModes` sit on the **resource content** `_meta.ui` (`cardResourceMeta()`). `june_show` puts `CardMeta` at the top level of the result `_meta`.
  - CSP stays minimal. All data goes through `app.callServerTool`, so there are no `connectDomains`.
  - It renders inline by default, with an optional "Open full" button (`requestDisplayMode` needs a user click).
- **Bridge:** the ext-apps `App`.
  - `ontoolinputpartial` renders a streaming preview with `<Renderer isStreaming>` if the host sends it (unverified on Claude).
  - `ontoolresult` reads `_meta` `CardMeta` and renders the final card.
- **OpenUI runtime:** `<Renderer library={juneLibrary} response={openui} toolProvider={{ callTool: (p) => app.callServerTool(p) }} onAction={…} />`.
  - Our components:
    - `PostCard(xText, igCaption, trend, why, score, draftId)`
    - `TrendChip(topic, heat)`
    - `ScoreBadge(score)`
    - `RuleProposal(text, observationKey)`
    - `CardHeader(title, subtitle)`
    - `Stack`
  - Actions:
    - **Post on X:** `@OpenUrl("https://x.com/intent/post?text=…")` goes to `app.openLink`, then `Mutation("june_mark", {opened_x})`. Verify the X intent URL.
    - **Copy for IG:** clipboard, then `Mutation("june_mark", {copied_ig})`. If the clipboard is blocked, fall back to a select-all box.
    - **Spicier / Shorter:** `@ToAssistant("Make idea 2 spicier")` goes to `app.sendMessage` (at most 8,000 characters, user gesture only).
    - **Kill:** `Mutation("june_mark", {killed})`, which hides the card locally.
    - **Yes / No** on a rule: `Mutation("june_remember", {kind:"rule", …})`, then `app.updateModelContext` so the model knows.
  - **Errors:** `onError` calls `updateModelContext` with the parse errors.
- **Look:** clean, mobile-first, at most 2 primary actions visible per idea with the rest in a "…" row (the ChatGPT inline-card guidance allows at most 2 actions). It follows the host's light or dark theme from the host context.
