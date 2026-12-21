# 13 — Content formats: real content with production plans (design)

Status: draft for the creator's approval, 2026-12-22. Research and every citation:
`plans/research/content-formats.md` (cited below as R§n).

## Intent

When a creator asks "what should I post today?", June hands Claude real content to make, not text. That means
a demo video, a talking video with B-roll, an AI video, a diagram or a carousel. Each comes with a production
plan that follows how creators actually work (R§3, R§4): the hook in the first 3 seconds, script beats, what the
viewer sees, A-roll lines matched to B-roll shots, on-screen text, length and aspect ratio. June then makes the
AI parts on the creator's Higgsfield.

Today the product does the opposite, so this is a fix as much as a feature:

- The idea contract only allows X as text (`xText`). Video exists only as an Instagram Reel (`reel`).
- Since #42, an X-only creator can't get a video plan at all. `june_show` refuses it ("no Instagram handle").
  This happened in production on 2026-12-22: Claude wrote two video concepts, June refused them, and Claude
  fell back to text.
- Nothing asks the creator what they want to make. Text is the silent default.

The creator's words: "the important part of a content creation is to create content, not write slop text…
it is not asking me what kind of video I want or suggesting a script or a plan, frames, A-roll or B-roll ideas."
They also said the plans must come from research on how content is made, not from the model's memory.

## Goals

1. Every idea has a **format**, chosen from a short list grounded in R§1–R§5. Text is one option and never the
   default.
2. **June asks the format** before the ideas, as one tap in the card. It keeps asking until the creator
   chooses a default. June offers to save a default once the creator has picked the same format twice.
3. Every video idea carries a **production plan**: hook, beats (say / show / on-screen text / who makes it),
   ending, length, aspect ratio, audio, and at least one real reference from `june_research` when Monid is
   connected.
4. Every image idea carries an **image plan**: the takeaway first, then slides (headline, what is drawn, who
   makes it), and the aspect ratio.
5. **Video and image plans work on X and on Instagram.** An X-only creator gets video plans.
6. **June makes the AI parts on Higgsfield**: AI video shots at the plan's aspect ratio (16:9 or 9:16), and
   images with an image model. The cost is shown first and confirmed, as today.
7. The rules from the research are **enforced in code** where they can be checked (lengths, aspect ratios,
   first beat, the platform for each format). `june_show` refuses bad plans with a message that says how to fix
   them, as `platformProblems` does today.

## Non-goals (this round)

- Stitching clips into one finished video. June makes the AI shots and images; the creator records the
  screen and face parts and edits. The card gives the edit order (the beats with timings).
- Editing the creator's own uploaded clips, which needs upload into June (still deferred). The plan still
  tells them what to film and how to cut it.
- Threads, polls and X Articles.
- Ranking formats by how the creator's own past posts did. A later "repeat what works" step can add this (R§4).
- Handle verification (the creator chose "skip for now").

## Anti-goals (a failure even if it works)

- Text as the default, or as the fallback when a plan is refused or Higgsfield is not connected. If
  Higgsfield is missing, the plan still shows and the AI parts say "connect Higgsfield to make these".
- AI footage that shows the product's real behaviour or a real-looking person. AI is for stylized or
  metaphor B-roll only (R§6).
- More required questions at setup. The format question happens in the flow, is one tap, and "June's pick"
  is always one of the choices.
- Generic plans made from memory. Video plans must cite research references when Monid is connected.
- Breaking old drafts: existing `xText`, `igCaption` and `reel` drafts keep rendering.

## Constraints

- June never calls an LLM server-side. Claude writes every plan; June supplies the rules, validation, memory,
  the card and the Higgsfield calls.
- Tool results stay under 8k characters. `next` in `june_today` is capped at 600 characters (598 used today).
  The OpenUI custom-layout prompt is at 7,914 of 8,000.
- Higgsfield runs through the creator's own OAuth MCP connection (`src/reels/higgsfield.ts`). Their credits
  pay. Always estimate, then confirm.
- The Higgsfield image tool's exact parameters come from third-party docs (R§7). Verify them with the live
  `tools/list` and `models_explore` on a connected account before coding. Both calls are free.
- The UI is monochrome and reference-driven, with no emoji or "AI slop" look (plans/12).
- Git flow: branch from dev, PR into dev, all checks green. No production deploy without the creator's go.
- Time box (the creator's choice): this work stops at 6 PM IST on 2026-12-22, then Night Shift starts (due
  2026-12-23 23:59 IST). Build in PR order. Whatever isn't done by then waits until after Night Shift.
- Higgsfield check (the creator's choice): the creator connects Higgsfield on their local June. Then:
  - Only the free calls are made first (`tools/list`, `models_explore`).
  - Any paid test (one image, one short 16:9 clip) waits until the creator has seen the credit cost and said
    yes.
  - The live calls also give Higgsfield's image domain, which the card's CSP `resourceDomains` needs for
    thumbnails.

## Approaches considered

1. **Ask first, every time.** The card always opens with "What do you want to make?". This is always
   explicit, but it costs a tap on every visit.
2. **Content-first, no question.** The three ideas come in three different formats, each with a switch. This
   is the fastest, but it never asks, and not being asked is what the creator complained about.
3. **Ask, then remember** (chosen). The creator first picked "ask once, remember", then changed it: "not once…
   ask a couple more times, twice or thrice. Once the user wants to go with a certain content type by default,
   then it can remember."

The decision is approach 3. June asks on every visit until the creator chooses a default. June offers the
default only after the same format is picked twice, and saves it only when the creator taps Yes.

How the question is asked is my call. It is a **card picker**, not a question typed by Claude in chat. One
tap is faster than typing, the same picker works on every visit, and it is the same pattern as the profile card
(#39). If the card can't render, `june_today` also returns the options as text so Claude can ask in chat.

## Formats

These formats and their numbers come from the research. The "June makes" column is what Higgsfield produces.

| Format          | What it is                                                                                 | X frame                            | Instagram frame                                         | Length                            | June makes                                |
| --------------- | ------------------------------------------------------------------------------------------ | ---------------------------------- | ------------------------------------------------------- | --------------------------------- | ----------------------------------------- |
| `demo_video`    | Screen recording of the product doing one job, with the creator's voiceover; face optional | 16:9 · 1080p                       | 9:16 Reel recut (screen on top, face or captions below) | 45–100 s target; ≤ 140 s (free X) | AI B-roll or opener shots                 |
| `podcast_clip`  | A cut from a conversation: podcast, interview, two people talking                          | 16:9 · 1080p (both faces in frame) | 9:16, speakers stacked, or crop to whoever is talking   | 20–90 s                           | AI B-roll cutaways (optional)             |
| `talking_video` | Creator to camera (A-roll) with B-roll matched to lines                                    | 9:16 · 1080p                       | 9:16 · 1080p                                            | 15–60 s target; ≤ 180 s           | AI B-roll shots                           |
| `ai_video`      | Fully generated, stylized or metaphor                                                      | 16:9 or 9:16                       | 9:16                                                    | 5–30 s (1–4 clips of 4–15 s)      | every shot                                |
| `diagram`       | One idea per image: a flow, an architecture, a before/after                                | 16:9 image(s), 1–4                 | carousel, 4:5                                           | 1–4 images                        | the images (or the creator's screenshots) |
| `carousel`      | 3–10 slides that teach one thing                                                           | 4:5 or 1:1 (X carousel, up to 20)  | 4:5 or 3:4                                              | 3–10 slides                       | the slides                                |
| `text`          | A single post                                                                              | text                               | not offered                                             | ≤ 280 chars                       | nothing                                   |

These frames are **June's recommendation, not a lock** (see "Frames: the creator decides").

Where the numbers come from:

- Demo videos are 16:9 because launch data favours it on X: 89–95% of high-reach launches were horizontal,
  and 16:9 had about 11× the median views. The median length was 83–85 s (R§3).
- Podcast clips and demos stay 16:9 on X because the content lives in the width: both faces, or a screen.
  Landscape plays inline in X's timeline; vertical opens the full-screen viewer. On Instagram, Reels are 9:16:
  stack the speakers or follow whoever is talking (R§8, mostly vendor guidance).
- Talking and AI videos are 9:16 because of X's vertical push and the Instagram sweet spot (R§1, R§2).
- Carousels win engagement on Instagram (R§1).
- Text stays available because some data still shows a higher engagement rate for it (R§1). It is X only,
  because Instagram has no text post.

June's pick (the highlighted choice in the picker) is chosen by Claude, which knows today's topic. Claude
passes it with a one-line reason when it calls `june_show`. When Claude passes none, June's fallback is
`demo_video` if the creator has an X handle, `talking_video` otherwise. That fallback follows the research
reading in R§1 and R§3, and is my call.

## The flow

1. The creator asks "what should I post today?". Claude calls `june_today`.
2. `june_today` returns `format`. The fields are `default` (a format or null), `ask` (true when there is no
   default), `options` (each with a label, a spec line and the platforms it fits), `picks` (the last 3), and
   `offerDefault` (true when the last two picks are the same).
   - With `ask: true`, `next` says to show the picker first.
   - With a default, `next` says to write ideas in that format.
3. **When asking**, Claude calls `june_show` with `ask: { suggested, why }` and no drafts, and the card shows
   the picker. When the creator taps a format, the card does two things:
   - It calls the card-only tool `june_format` to record the pick.
   - It sends a chat message from the creator, such as "Let's make a demo video", so Claude continues.

   When `offerDefault` is true, the picker shows one more line after the tap: "Make demo video your default?
   Yes / Not yet". Yes saves the default. "Not yet" means June offers again only after two more matching picks.
4. Claude calls `june_research` for video formats, as the instructions already say. Then it writes 1–3 ideas
   in the chosen format and calls `june_show` with the drafts. June validates them and refuses with fix
   messages if needed.
5. The card shows each idea's plan and a **Make** button for its AI parts.
   - A video idea shows "Make 2 shots · about 45 credits".
   - An image idea shows "Make 3 images · about 6 credits".
   - Make runs the existing estimate-then-confirm flow, generalized from `june_make_reel`.
6. Once a default exists, the card shows a small "Demo video · Change" chip above the ideas. Change reopens
   the picker. The default can also be edited or cleared in the profile card and the dashboard ("Ask me each
   time").

### What counts as a pick and as a visit (my calls)

- **A pick** is recorded in two cases. One is when the creator taps a format in the picker (`june_format`).
  The other is when `june_show` saves drafts in a format and no pick was recorded in the last 6 hours. That
  covers a creator who answers in chat or types "make a carousel".
- **A visit** is a `june_today` call more than 6 hours after the last pick. Within 6 hours, `june_today`
  returns `ask: false` with the current format, so "more ideas" in the same session doesn't ask again.
- **Text** can be picked any time, but it is never offered or saved as a default. The default offer skips it.

### Frames: the creator decides

The creator said: "I should be able to tell the video aspect ratio and resolution I want, and it should also
know the right format for posting on each platform and for what content." So:

- **June recommends** a frame (aspect ratio and resolution) for each platform from the table above. The
  recommendation depends on the content type and the platform: a podcast clip is 16:9 on X and 9:16 stacked on
  Instagram.
- **The creator overrides it** for one idea, either with the frame chips on the card or by telling Claude
  ("make it 9:16, 1080p"). Claude passes `frames`, and June uses them.
- **June remembers an override** as the creator's frame for that content type ("my demos: 16:9, 1080p"). It
  shows and can be reset in the profile card. This is a setting the creator chose, so no ask-twice rule
  applies.
- **June warns but doesn't refuse** when a frame goes against the platform. One example: a 16:9 Reel shows
  letterboxed on Instagram. June refuses only what the platform can't take (see the checks).
- **Resolution:**
  - Video is 720p or 1080p. The recording advice is always 1080p (1920×1080 or 1080×1920, 30 fps).
  - AI shots default to 720p, which is cheaper. 1080p costs more credits, and the card shows the price.
  - 4K is offered only if the live `models_explore` check shows the model supports it.
  - Images are 2K by default, with 4K as an option.
- **When an idea goes to both platforms** and the frames differ, the card shows both. Make has one button per
  frame ("Make for X · 16:9" and "Make for Instagram · 9:16"), each with its own cost, so credits never double
  without the creator choosing it.

## Text sketches

The picker (monochrome; "June's pick" has a filled border; no emoji):

```
What do you want to make today?
┌──────────────────────────────────────────────┐
│ Demo video          16:9 · about 80 s  JUNE'S PICK│
│ Your agent refusing a refund, on screen      │
└──────────────────────────────────────────────┘
  Talking video       9:16 · 15–60 s
  AI video            9:16 · 5–30 s
  Diagram             1–4 images
  Carousel            3–10 slides
  Text post           X only
```

A video idea:

```
1  Demo video · 16:9 · 78 s                          8/10
HOOK 0–3 s   "I tried to break my own support agent."
             on screen: trying to break my agent
0:03  SAY  "Attempt one: the package never arrived."   SHOW  screen: chat   SCREEN
0:11  SAY  "Attempt two: I get angry."                 SHOW  screen: chat   SCREEN
0:18  SHOW  a parcel on a doorstep, slow push-in                            AI
...
0:70  END  "A good agent knows when to say no."  ·  CTA: comment "agent"
Based on: "I tried to return a kettle to 5 AI agents" (1.2M views)
You record: 3 screen clips · 1 face clip      June makes: 2 shots   [Make · ~45 credits]
Post to  [X]  [Instagram]      the line above the video (X) / the caption (IG)
```

## Contract changes (`src/core/contracts.ts`)

`DraftInput` gains `format` and one plan, and keeps the old fields for old drafts:

- `format`: the seven values above. It is required for new drafts. A legacy draft with `reel` maps to
  `talking_video` or `ai_video`; one with only `xText` maps to `text`.
- `xText` (≤ 280): the text that goes with the post on X. It is required for `text`, and for any format
  posted to X.
- `igCaption` (≤ 2200): the Instagram caption. It is required when the idea is for Instagram. `reel.caption`
  stays accepted for old drafts.
- `video` (the `VideoPlan`, for the three video formats):
  - `hook`: `say` (≤ 120 chars, said by 3 s) and `onScreen` (≤ 60 chars, about 7 words). R§3: about 7 words
    by 3 s. R§1: the hook is in the first 3 s.
  - `frames`: `{ x?: Frame, instagram?: Frame }`, where a Frame is `{ aspect: "16:9" | "9:16" | "1:1" | "4:5",
    resolution: "720p" | "1080p" | "4k" }`. Missing frames get June's recommendation, or the creator's saved
    frame for that content type.
  - `seconds`: the total length. It is checked against the format's range and the platform caps (X free
    ≤ 140 s; Instagram ≤ 180 s for recommendation).
  - `beats`: 2–20 items, in time order. Each beat has:
    - `at` (start second);
    - `say` (an A-roll line, optional);
    - `show` (what the viewer sees);
    - `source`: `screen` (the creator's screen recording), `film` (the creator films it: face or real B-roll),
      `ai` (June makes it; needs `prompt`) or `graphic` (a text or end card);
    - `onScreen` (optional).

    Rules:
    - The first beat may not be `graphic`; open on a face or the product moving (R§3: a face beats a text card
      about 6×).
    - An `ai` beat is 4–15 s (Seedance), and its `prompt` is ≤ 400 chars.
    - The descriptions say "a new shot every 3–5 s" (R§3).
  - `ending`: the payoff or CTA, ≤ 120 chars.
  - `audio`: optional.
  - `references`: 0–4 items. When the creator's last `june_research` (within 24 h) returned references, at
    least one reference URL must be one of them. When research found none or failed, references are optional
    and the card says "no references found". (My call. This checks for real research, not just a link.)
- `image` (the `ImagePlan`, for `diagram` and `carousel`):
  - `takeaway`: the one point, written first, ≤ 120 chars (R§5).
  - `frames`: as for video, with aspects `"16:9" | "1:1" | "4:5" | "3:4"` and resolution `"2k" | "4k"`.
  - `slides`: a diagram has 1–4, a carousel 3–10. Each slide has:
    - `headline` (≤ 60);
    - `visual`: what is drawn, ≤ 400 chars; the description says "≤ 9 nodes, one accent colour, labelled
      arrows";
    - `source`: `ai` (needs `prompt`) or `screenshot` (the creator supplies a real screenshot or chart).

    For a carousel, the description says slide 2 is a second hook and the last slide asks people to send it on
    (R§1, R§5).
- `reel`: accepted as before (legacy) and rendered as before.

`june_show` also gains `ask: { suggested: Format, why: string ≤ 120 }`. When `june_show` stores a draft, its
result includes `notes`: one line per frame that goes against the platform (a warning, not a refusal). A call may carry drafts, a profile, or
`ask`.

The checks in `june_show` (extending `platformProblems`):

- The format must match its plan: video formats need `video`, `diagram` and `carousel` need `image`, `text`
  needs `xText` and no plan.
- `text` is refused for Instagram.
- An idea with `video` or `image` is allowed for X, which removes the bug from #42.
- An Instagram idea is `video` or `image` with `igCaption`. It is never a caption alone.
- Frames:
  - Only what the platform can't take is refused. An Instagram Reel must be between 1.91:1 and 9:16. An
    Instagram carousel must be 1:1, 4:5 or 3:4, all slides the same.
  - Anything else that differs from the recommendation becomes a note, for example 16:9 on a Reel or 9:16 for
    a screen demo on X.
- The length and beat rules listed above.
- The references rule.

Every message says how to fix the call.

## Data (`src/db/schema.ts`, one drizzle migration)

- `creators.last_research` (jsonb, nullable): `{ at, urls[] }`, written by `june_research`. It is used by the
  references check, because the in-memory research cache doesn't survive across Vercel instances.
- `creators.content_formats` (jsonb, nullable). Its fields are `frames` (the creator's saved frame for each
  content type and platform), `default` (a format or null), `picks` (the last
  3 picks, each a format with a date) and `offerSnoozed` (the number of picks at the last "Not yet").
- `drafts.format` (text, nullable for old rows).
- `drafts.plan` (jsonb): `{ video }` or `{ image }`. The old `reel` column stays.
- `drafts.media` (jsonb): the made outputs, each with kind (video or image), url and beat or slide index. The
  old `video_url` stays and keeps working.
- The idempotency key adds the format and plan, so the same idea in two formats is stored twice.

## Tools

- `june_today`: returns `format` as in step 2, and a shorter `next`. The two current `formatFor` lines are
  replaced by one format line, so the total stays ≤ 600.
- `june_show`: takes `ask`, the new draft fields and the new checks. Its description and the server
  instructions are rewritten: every idea has a format, June asks first, text is one option.
- `june_format` (new, card-only, `visibility: ["app"]`). Input is `{ pick?: Format, makeDefault?: boolean,
  snooze?: boolean, frame?: { format, platform, aspect, resolution } }`. It updates `content_formats` and returns the new state to the card.
- `june_make` and `june_make_status` (generalized from `june_make_reel` and `june_reel_status`). They are
  visible to Claude and the card, as `june_make_reel` is today, so "make the carousel" works from chat too.
  Input is `{ draftId, platform, confirm }`. It makes the shots in that platform's frame.
  - Videos: each `ai` beat (or the old Reel shots) is sent to `generate_video` with the plan's `aspect`.
  - Images: each `ai` slide is sent to the image tool (verified first; expected `generate_image`, an
    image model such as `nano_banana_pro`, at the plan's aspect).
  - Results are saved in `drafts.media`.
  - `june_make_reel` and `june_reel_status` stay as card-only aliases, so cards already open keep working.
- `june_research`: unchanged, except that its description says to call it before any video format.
- The profile card, profile save and dashboard: add "Default format", which can be a format or "Ask me each
  time".

## Card (`ui/src`)

- A new picker view (above) with the default offer line.
- `PostCardView` renders by format:
  - The video plan: the hook block, then the beats as rows of time, SAY, SHOW and a source tag, then the
    ending, then "Based on" references.
  - "You record" and "June makes" summaries, and the Make button.
  - The image plan: the takeaway, the slides with their headlines and visuals, and the made images as
    thumbnails once done.
  - The text: as now.
- The "Post to" switch: X shows `xText`, Instagram shows `igCaption`. The X intent link pre-fills the text.
  The media is attached by the creator.
- A "Format · Change" chip when a default exists.
- Frame chips on each video and image idea (aspect, resolution, one row per platform), with June's pick
  marked. Changing one updates the idea and saves the creator's frame through `june_format`.
- An AI label hint on Instagram when a plan has photorealistic `ai` parts (R§1, R§6). It is a hint, not a
  check.
- Visual harness scenarios: picker, picker plus default offer, demo video on X only, talking video on both,
  diagram, carousel, made images. Stills at dark-720 and light-390.

## Left to the builder

- Exact field names inside `VideoPlan` and `ImagePlan`, and how old `reel.aroll`/`broll` map to beats for
  display.
- How `june_make` stores job ids for images and videos (one list or two), and how status is polled.
- Whether `june_make_reel` and `june_reel_status` become thin wrappers or stay as they are with shared code.
- Wording of descriptions and refusal messages, within the limits above.
- The order of PRs. One release after PRs 1–3, because PR 1 alone accepts X video plans that the card can't
  show yet. Suggested:
  1. contract, checks and migration (this fixes the X-only video bug on its own);
  2. the picker and `june_format`;
  3. the card plan views;
  4. `june_make` images and 16:9.
