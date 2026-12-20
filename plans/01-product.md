# 01 · Product: June

## One line

June is a posting buddy for creators that lives inside the AI chat they already pay for. Ask "what should I post today?" and get three ready posts for X and Instagram, written in your voice and riding what's trending in your niche. June gets better every time you come back.

## Who it's for

Creators who post on X and Instagram and already pay for Claude (and later ChatGPT). They're **not technical** and don't want to read setup docs. They decide fast and want something they can tap.

## Why they'd pay (the hook)

- **"June learns you."** Every visit, June checks how your last posts did and proposes **one** rule backed by your own numbers, e.g. "End X posts with a question: 2.1× your usual engagement over 5 posts." Tap Yes and it sticks. Tap No and June never suggests it again.
- **Zero new apps or subscriptions for the brain.** The thinking runs on the creator's own Claude plan. Data comes from their own Monid credit ($1 free at signup, about a cent a day). June itself costs us $0 to run per creator. That's the basis for a future paid tier (more platforms, scheduled morning briefs, team voice), which isn't built for the hackathon.
- **Proof people pay for this category:** usehooky.com (AI marketer in Claude/ChatGPT, paid plans) and Mynahcast ("works with the AI agent you already pay for", brand voice, 7-day trial). June's angle is to learn from your own results and to show its picks in an interactive card, not a wall of text.

## The flow (what the creator does)

1. **Find June.** On june.kishrex.com, one big button reads **"Add June to Claude"**, with a second option: "or paste this into Claude: _Set me up with June: june.kishrex.com/setup_".
2. **Add (2 taps).** The button is Claude's official prefilled link `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=June&connectorUrl=https%3A%2F%2Fjune.kishrex.com%2Fmcp`. Claude opens the Add dialog already filled in, and the creator taps **Add**, then **Connect**. (Claude never adds a connector on its own, and custom connectors are never suggested in chat, so the link is the shortest path. Source: plans/research/01-anthropic.md.)
   - If they pasted the sentence instead, Claude reads `/setup`, which is written for the agent, and replies with that same button-link plus "tap Add, then Connect".
3. **One box.** Connect opens June's sign-in page: **"Paste your Monid key"**, with a "Get a free key ($1 credit, no card)" link, plus their **X handle** and **Instagram handle**. Tap **Connect June**. We check the key with a free Monid call before saving anything.
4. **First ask.** "What should I post today?" June reads their recent posts. On the first run Claude writes a short **voice profile** from them and saves it, then shows the **June card**.
5. **The June card** (renders right in the chat):
   - 3 post ideas. Each has the X text, the Instagram caption, a **score** (1–10), a one-line **why**, and a **trend chip** ("riding: #homecafe").
   - Buttons on each idea: **Post on X** (opens X with the text filled in; June never posts by itself), **Copy for IG**, **Spicier**, **Shorter**, **Kill**.
   - When June has spotted a pattern: a **"June noticed…"** strip with **Yes / No**.
6. **Come back tomorrow.** June notices which ideas they actually posted and how those did, then proposes the next rule.

## What June never does

- Posts on its own. Every post is the creator's tap.
- Asks for passwords or platform logins. It only needs public handles and a Monid key.
- Runs its own AI model or charges for one.

## Scope for the hackathon (deadline Mon Dec 21, 1:29 PM IST)

- In: Claude (web and desktop; the card also renders on mobile), X and Instagram, the learning loop, the card, one-box setup.
- Stretch: verify it in ChatGPT where custom MCP apps are allowed (Business/Enterprise/Edu web, per OpenAI's help center).
- Out: auto-posting, scheduling, TikTok/YouTube, billing, team accounts.

## Success for the demo (about 1 minute)

Landing → Add June to Claude (2 taps) → paste key → "what should I post today?" → card with 3 ideas → tap Spicier → tap Post on X (the intent opens) → "June noticed…" → Yes. That shows OpenUI rendering generative UI inside Claude, live Monid data and the learning hook.
