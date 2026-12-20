# 11 · Experience redesign: "soft social"

Owner feedback (2026-12-21): the card "looks like a code editor". June is for non-technical creators who won't read much. It should feel like the apps they already live in: simple, soft, friendly, few words, one obvious tap.

## Where the style comes from

I searched Pinterest through treg on 2026-12-21 ("content creator app ui design", "social media post card ui mobile", "pastel ai assistant app ui cards", "swipe cards ui animation mobile app"). The saved images are in the scratchpad `ui-ref/pins/`. What I took from each:

- **"Hi Rosé 👋, are you ready to create your content today?"** (a3): pastel peach and lavender wash, a friendly greeting with emoji, one serif italic accent word, ideas as simple rows with a single "Start" action.
- **"Post Feed Card"** (b0): a post shown the way it will really look. White card, ~28px radius, no border, avatar pill with name and handle, big readable text.
- **Nina Skrbic social app** (a6, a14): pill chips ("For you", "Art"), round icon buttons, a black pill as the one primary action.
- **Assistant cards** (c2 "Good morning 👋", c16 "Good evening, Olivia!", c14): lots of white space, soft gradient background, one card in focus, a short status line while working ("Analysing your insights…").
- **Swipe decks** (d10 Julienne, d4, b13 event cards): one card at a time, the next card peeking, spring motion when a card leaves.

## The flow (4 moments)

1. **Connect (once, about a minute).** Landing page → **Add June to Claude** → Claude's dialog opens prefilled → Connect → June's one-screen page: paste the Monid key, add your @handles, tap **Connect June**. There's a "No key yet? Get one free →" link with 3 tiny steps. Nothing else on that screen.
2. **Ask (daily).** "What should I post today?" → the card says "June is reading your posts and today's trends…" → 3 ideas, **one at a time**, in a swipeable deck.
3. **Act (one tap).** Each idea looks like the real post (avatar, name, handle). One big button, **Post on X** or **Copy & open Instagram**, and three small emoji pills: 🌶️ Spicier, ✂️ Shorter, 👋 Skip. Swipe or use the arrows for the next idea.
4. **Learn (next time).** A "June noticed" card at the top, e.g. "Posts that end with a question got 2.1× your usual replies. Keep doing that?" with **Keep it** / **Nah**. Once accepted it shrinks to "✓ June will remember that."

## Card layout (top to bottom)

1. **Greeting:** a June sun badge (gradient circle), "Hey @mayabrews 👋", and the subline "3 posts ready for today". One word in serif italic is fine ("ready").
2. **June noticed** (only when there is a rule): a white card with a soft gradient hairline, "💡 June noticed", one sentence, then [Keep it] (dark pill) and [Nah] (ghost pill).
3. **Deck:** one idea card at a time. Horizontal scroll-snap with the next card peeking 12–16px, dots plus "1 of 3" below, and arrow buttons on wide screens or hover. Swiping works on touch and trackpad. Arrow keys work when the deck has focus.
   - **Top row:** platform pills [𝕏 X] [Instagram] on the left (logo plus word) and a vibe pill on the right in place of the numeric score: 8–10 "🔥 Hot pick", 6–7 "✨ Solid", ≤5 "🌱 Worth a try".
   - **Preview:** an initials avatar in a gradient circle, the handle, "· now", and the post text at 17px, line height 1.5. Instagram mode shows the caption the same way.
   - **Below the text:** the trend chip ("🔥 #homecafe" for a trend, "🌱 Evergreen" otherwise) and the reason as one muted 13px line starting "💡". No grey boxes.
   - **Character count:** shown only when an X post passes 260 characters.
   - **Primary:** a full-width pill. X mode: black "Post on 𝕏". IG mode: Instagram-gradient "Copy & open Instagram" (copy first while still inside the click, then `openLink("https://www.instagram.com/")`).
   - **Secondary:** a row of three soft pills, "🌶️ Spicier", "✂️ Shorter", "👋 Skip", each at least 44px tall.
4. **No footer:** remove the "June · learns what works for you" line. "Open full", if it stays, becomes a small icon in the header.

## States

- **Loading:** pastel shimmer cards and "June is reading your posts and today's trends…" with gentle bouncing dots.
- **Rewriting (Spicier/Shorter):** that idea's text shimmers, with "Rewriting… 🌶️" or "Making it shorter… ✂️". The tweak message asks Claude to show just that rewritten idea (`june_show` accepts 1–3 drafts).
- **Posted:** the button turns into "✓ Opened in X". A small line: "June will check how it did next time."
- **Copied:** "✓ Copied, paste it in Instagram". If the clipboard is blocked, select the text and show "Press and hold to copy".
- **Skipped:** the card flies out to the side (translate plus a slight rotate, about 280ms), the deck moves to the next card, and a small toast says "Skipped".
- **All skipped:** "All clear ✨" and a **Get 3 new ideas** button that sends a message to Claude.
- **Error:** "😕 Something went wrong" and a **Try again** button.

## Design tokens (card, landing page and connect page all use these)

- **Light:**
  - canvas `linear-gradient(160deg, #FFF3EC 0%, #F7F0FF 52%, #EEF5FF 100%)`
  - surface `#FFFFFF`, ink `#17151F`, ink-soft `#6E6A7C`, hairline `rgba(23,21,31,.06)`
- **Dark:**
  - canvas `linear-gradient(160deg, #1E1826 0%, #191A2B 55%, #141B2A 100%)`
  - surface `#24212F`, ink `#F5F3FA`, ink-soft `#A7A2B8`
  - the primary pill flips to white with dark text
- **Brand (June sun):** `linear-gradient(135deg, #FF8A4C, #FF5E8A)`. Instagram: `linear-gradient(90deg, #F58529, #DD2A7B, #8134AF)`.
- **Chips:**
  - hot: `#FFE8DC` background, `#C2410C` text
  - steady: `#E7F6EC` background, `#15803D` text
  - info: `#EEE9FF` background, `#5B45C9` text
  - dark mode uses the same hues at about 18% alpha on the surface
- **Shape:** canvas radius 28, cards 24, buttons and chips fully rounded (999), icon buttons 44px circles. Shadow `0 1px 2px rgba(40,30,80,.04), 0 12px 32px -8px rgba(80,60,140,.14)`. No 1px grey borders on cards.
- **Type** (system fonts only, nothing downloaded):
  - main: `ui-rounded, "SF Pro Rounded", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`
  - accent: `ui-serif, "New York", "Iowan Old Style", Georgia, serif` (italic, one word)
  - sizes: greeting 22/600, post 17/400, meta 13, buttons 15/600
- **Motion:**
  - ease `cubic-bezier(.2,.8,.2,1)`; pop `cubic-bezier(.34,1.56,.64,1)`
  - durations: press 120ms (scale .96), state change 240ms, enter 420ms with a 70ms stagger (rise 12px and fade in)
  - success pops scale 1→1.06→1
  - `prefers-reduced-motion`: no transforms, opacity only, 150ms or less

## Code integrity and data flow (unchanged rules, restated)

- The card has no network access. Every tap goes through Claude's bridge: `callServerTool` (june_mark, june_remember), `openLink` or `sendMessage`. CSP stays as is: no outside fonts, images or scripts, so nothing leaks a creator's IP. The avatar is initials, not a fetched photo.
- Every card → server input is parsed with the shared zod schemas (`MarkInput`, `RememberInput`) before it is sent. The server re-checks that the draft belongs to the creator (`june_mark` filters on `creatorId`).
- Post text is data. It is rendered as text, never as HTML (no `dangerouslySetInnerHTML`).
- `openLink` targets only `https://x.com/intent/tweet?text=…` (encoded) and `https://www.instagram.com/`, through one allowlist check.
- The Monid key never reaches Claude or the card. It stays encrypted at rest and is only decrypted server-side to call Monid.
- No new runtime dependencies. Animation is CSS only.
