# Content formats: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Ideas come as real content (video, podcast clip, diagram, carousel, text as one option) with production
plans and creator-set frames, asked in the card, made on Higgsfield.

**Architecture:** The shared contract is done on `feat/content-formats`:

- `src/core/contracts.ts`: Format, VideoPlan, ImagePlan, frames, FormatState, FormatInput, ShowInput.ask,
  CardMeta.ask/format.
- `src/formats/catalog.ts`: FORMAT_INFO, frameFor, formatsFor, fallbackPick, MAX_VIDEO_SECONDS.
- `src/formats/state.ts`: readContentFormats, formatState, applyPick, applyDefault, applySnooze, applyFrame,
  currentPick, SITTING_MS.
- `src/reels/schemas.ts`: MAKE_TOOL_NAMES, MakeInput, MakeStatusInput, MakeJobOutput.
- The migration `drizzle/0004_content_formats.sql`.

Four tasks build on that in parallel, each in its own worktree. They only touch their own files, except that
Tasks 1, 2 and 4 each edit one marked region of `src/mcp/server.ts`.

**Tech stack:** Next.js 16, mcp-handler, zod 4, drizzle and Postgres, React with OpenUI (react-lang), Vitest, biome.

**Spec:** `plans/13-content-formats.md`, research in `plans/research/content-formats.md`. Read both.

## Global Constraints

- Docker only: `scripts/dc <cmd>`. First run `scripts/dc npm ci` in a new worktree. Use your own database:
  `JUNE_DB=june_tN scripts/dc npx drizzle-kit migrate`, then test with the same `JUNE_DB`.
- Check (it must pass before you hand back):
  `JUNE_DB=june_tN scripts/dc sh -c 'npx biome check src app ui/src tests; npx tsc --noEmit -p .; npx vitest run --exclude ".claude/**"'`.
  Don't use `npm run check`: it trips on nested worktrees.
- June never calls an LLM server-side and never posts for the creator. Never print or commit secrets.
- Tool results stay under 8k chars. `june_today.next` is ≤ 600 chars. The june_ui_guide prompt is < 8,000
  chars (a test exists).
- Text is never the default and never the fallback. Text is X only.
- Frames are a recommendation, not a lock. Refuse only what the platform can't take: an Instagram carousel
  must be 1:1, 4:5 or 3:4. Video length is capped at 140 s when the idea is for X and 180 s when it is for
  Instagram.
- Monochrome card UI, no emoji. Commit with Conventional Commits. Every commit ends with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never push, never merge.
- Old drafts (`xText`, `igCaption`, `reel`, no `format`) keep working everywhere.

## Review Focus

1. A legacy draft without a format (an old card, or an old row) must still render and store. Its idem key
   must be unchanged when it has no format and no plan. (Task 1 test.)
2. An X-only creator must get a video plan stored and shown. This is the production bug from 2026-12-22.
   (Task 1 test.)
3. Picks made in chat count: `june_show` records a pick when none was made in the last 6 h. A second
   `june_show` in the same sitting doesn't add another. (Task 1 test.)
4. A frame change from the card must update the idea and the saved frame together, and only for the
   creator's own draft. (Task 2 test.)
5. Make with no `ai` beats or slides must explain that everything is filmed by the creator, and must not
   call Higgsfield. (Task 4 test.)

---

### Task 1: june_show takes formats, plans and the picker

**Files:**

- Modify: `src/mcp/tools/show.ts`
- Modify: `src/mcp/server.ts`: only the june_show `description` string and the `INSTRUCTIONS` constant
- Test: `src/mcp/show.test.ts`

**Interfaces:**

- Consumes:
  - `FORMAT_INFO`, `frameFor`, `formatsFor`, `MAX_VIDEO_SECONDS` (catalog);
  - `readContentFormats`, `formatState`, `applyPick`, `currentPick` (state);
  - `VideoPlan`, `ImagePlan`, `MediaItem`, `isVideoFormat`, `isImageFormat` (contracts).
- Produces:
  - `planProblems(list: DraftInput[], creator: {x: string|null; instagram: string|null}, lastResearchUrls: string[] | null): string[]`,
    which replaces `platformProblems`;
  - `frameNotes(list: DraftInput[], resolved: Array<{x?: Frame; instagram?: Frame}>): string[]`;
  - `idemKey(creatorId, {xText, igCaption, format?, plan?})`;
  - stored rows with `format`, `plan` (`{video}` or `{image}` with the frames filled in per platform) and
    `media`;
  - `CardMeta.drafts[]` with `format` (legacy mapped), `video`/`image`/`media`;
  - `CardMeta.ask` and `CardMeta.format` (`formatState`).

- [ ] **Step 1: Write the failing tests** in `src/mcp/show.test.ts`. Each one asserts the message or the
      stored row:
  - `"X-only creator: a demo_video with a video plan is stored and shown"`: `draftIds.length === 1`; the row
    has `format "demo_video"` and `plan.video.frames.x` equal to `{aspect:"16:9", resolution:"720p"}`.
  - `"refuses a new idea without format"`: the message contains `"add format"`.
  - `"refuses text with igCaption"`: the message contains `"text is X only"`.
  - `"refuses a video format without video"` and `"refuses a diagram without image"`.
  - `"refuses a first beat that is a graphic"`: the message contains `"open on a face or the product"`.
  - `"refuses beats out of time order"`.
  - `"refuses a 141 s demo for X"`: the message contains `"140"`. A 170 s demo for Instagram only is
    accepted.
  - `"refuses an Instagram carousel at 16:9"`: the message contains `"1:1, 4:5 or 3:4"`.
  - `"refuses a carousel with 2 slides"`: carousels need 3–10, diagrams 1–4.
  - References:
    - `"requires a research reference when the last research returned urls"`. Set `creators.last_research =
      {at: now, urls: ["https://youtube.com/watch?v=a"]}`. A plan with no matching reference is refused, with
      `"june_research"` in the message.
    - `"references are optional when last research is null, empty, or older than 24 h"`.
  - `"notes a 16:9 video for Instagram"`: `structuredContent.notes` has one entry containing `"letterboxed"`.
  - `"keeps the old idem key for legacy drafts"`: `idemKey(c,{xText:"a",igCaption:""})` equals the sha256 of
    `c+"\na\n"`.
  - `"stores and shows a legacy reel draft for an Instagram creator"`.
  - `"records a pick when none in the last 6 hours, not again in the same sitting"`: the first call gives
    `content_formats.picks.length === 1`; a second `june_show` with another format keeps 1.
  - `"ask shows the picker"`: `_meta.ask` is `{suggested:"podcast_clip", why}`, `draftIds` is `[]`,
    `_meta.format.ask === true`.
  - `"ask refuses text for a creator without X"`.
- [ ] **Step 2: Run them and confirm they fail.**
      `JUNE_DB=june_t1 scripts/dc npx vitest run src/mcp/show.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement in `show.ts`.**
  - Platforms: an idea is for X when it has `xText`, and for Instagram when it has `igCaption` or `reel`.
  - Legacy format mapping for card output:
    - `reel` with `aroll` → `talking_video`;
    - `reel` otherwise → `ai_video`;
    - `xText` only → `text`.
  - Fill the frames with `frameFor(format, platform, plan.frames, saved)` for each platform of the idea before
    storing. `saved` comes from `readContentFormats(creators.content_formats).frames`.
  - The pick goes through `applyPick` when `currentPick(cf, now)` is null, using the first draft's format.
  - The new `idemKey` adds `\n${format}\n${JSON.stringify(plan)}` only when format or plan is present.
  - Update `SHOW_HINT`.
  - Every refusal stays `"drafts.N: …"`, joined as today and capped at 1,000 chars.
- [ ] **Step 4: Rewrite the june_show description and `INSTRUCTIONS` in `server.ts`.**
  - Every idea has a format.
  - If `june_today.format.ask`, call june_show with `ask` first; when the creator picks, write ideas in that
    format.
  - Call `june_research` before any video format.
  - Video uses `video` (hook, beats, seconds, ending, frames only when the creator asked), image uses `image`,
    text uses `xText` only (X).
  - Never text by default. Never more than three sentences longer than today.
- [ ] **Step 5: Run the check (Global Constraints) and confirm it passes.** Then commit
      `feat(show): formats, plans, frames and the format picker in june_show`.

### Task 2: format state in june_today, the june_format tool, research memory

**Files:**

- Modify: `src/mcp/tools/today.ts`, `src/mcp/tools/next.ts`, and the june_research handler
  (`src/mcp/tools/research.ts` or `src/research/run.ts`, wherever it has the creator id and the references)
- Create: `src/mcp/tools/format.ts`
- Modify: `src/mcp/server.ts`: only add the june_format registration, card-only
  (`_meta: { ui: { resourceUri: CARD_RESOURCE_URI, visibility: ["app"] } }`)
- Test: `src/mcp/today.test.ts`, `src/mcp/format.test.ts` (new), and the existing research test file

**Interfaces:**

- Consumes: everything in `src/formats/state.ts`, `FormatInput`, `TOOL_NAMES.format`, `VideoFrame`,
  `ImageFrame`, `FORMAT_INFO`.
- Produces:
  - `TodayOutput.format: FormatState`;
  - `NextState.format: {ask: boolean; label: string | null; isDefault: boolean}`;
  - `juneFormat(ctx, input): Promise<ToolResult<FormatState>>`;
  - `creators.last_research = {at: ISO, urls: string[]}` after every successful research call (urls can be
    `[]`).

- [ ] **Step 1: Write the failing tests.**
  - today:
    - `"asks the format when there is no default and no pick in 6 h"`: `format.ask === true`, and `next`
      contains `"june_show with \`ask\`"`.
    - `"doesn't ask within 6 hours of a pick"`: `format.current` is set, and `next` names the format label.
    - `"uses the default"`: `next` contains `"Demo video (their default)"`.
    - Extend the existing every-combination test to include `format.ask` true/false and default on/off. All
      `next` values must be ≤ 600.
  - format.test.ts:
    - `"records a pick"`.
    - `"offerDefault after the same format twice"`.
    - `"makeDefault saves the pick; refuses text with a message containing \"can't be the default\""`.
    - `"snooze then two matching picks offers again"`.
    - `"frame saves for the format and updates that draft's plan frames"`.
    - `"frame for another creator's draft is refused"`.
    - `"frame refuses resolution 2k for a video format and 720p for an image format"`.
    - `"frame refuses text"`.
  - research: `"a research call writes last_research with the reference urls"`.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.**
  - `today.ts` reads `content_formats` and passes `formatState(readContentFormats(raw), new Date())`.
  - `next.ts` replaces `formatFor` with the format line:
    - ask: `"First ask the format: call june_show with \`ask\` {suggested, why}; write the ideas in the format
      they pick."`;
    - otherwise: `"Format: <label>[ (their default)]. Video → \`video\`, diagram/carousel → \`image\`, text →
      xText (X only)."`;
    - plus the platform line `"xText for X, igCaption for Instagram."`.
  - `juneFormat` validates the frame against `VideoFrame` or `ImageFrame` by
    `FORMAT_INFO[format].kind`, and writes `content_formats` (and the draft's `plan.<video|image>.frames`).
- [ ] **Step 4: Run the check and confirm it passes.** Commit
      `feat(formats): format state in june_today, june_format, research memory`.

### Task 3: the card: picker, plan views, frame chips, Make per platform

**Files:**

- Modify: `src/card/openui-lang.ts`, `ui/src/library.tsx`, `ui/src/meta.ts`, `ui/src/host-actions.ts`,
  `ui/src/App.tsx` (only if needed), `ui/src/prompt-options.ts`, `ui/src/styles.css`
- Regenerate: `scripts/dc npx tsx ui/scripts/gen-openui.ts`
- Test: `ui/src/library.test.tsx`, `ui/src/host-actions.test.ts`, `src/card/card.test.ts`,
  `tests/visual/host/fixtures.ts`, `tests/visual/shoot.mjs`

**Interfaces:**

- Consumes:
  - `CardMeta.ask`, `CardMeta.format`, and `Draft.format/video/image/media`;
  - `FORMAT_INFO`, `formatsFor`, `frameFor`;
  - `TOOL_NAMES.format` (`june_format`, input `FormatInput`);
  - `MAKE_TOOL_NAMES`, `MakeInput {draftId, platform, confirm}`, `MakeJobOutput` (Task 4 serves them, and
    the card only calls them).
- Produces:
  - `draftsToOpenUI` emits `picker = FormatPicker(suggested, why, offerDefault, lastPick)` when `ask` is set,
    and no PostCards;
  - PostCard gains an 8th optional arg `plan` (`{format, video?, image?, media?}`), with `null` for `reel`
    when there is no reel;
  - `pickMessage(format): string` in host-actions, e.g. `"Let's make a podcast clip."`.

- [ ] **Step 1: Write the failing tests.**
  - card.test:
    - `"ask emits FormatPicker and no PostCard"`;
    - `"a video draft passes plan as PostCard's 8th argument"`.
  - library.test:
    - `"FormatPicker lists only formats the creator can post: no Text post without X"`;
    - `"FormatPicker marks June's pick and shows its why"`;
    - `"video plan shows the hook, beats as m:ss with SAY/SHOW and source tags SCREEN/FILM/AI/CARD"`;
    - `"frame chips show the X and Instagram frames"` (16:9 · 720p and 9:16 · 720p for a demo);
    - `"Make button reads \"Make for X · 16:9\""`;
    - `"an image plan shows the takeaway and numbered slides"`;
    - `"made images render as thumbnails"`;
    - `"a default shows the \"Demo video · Change\" chip"`;
    - `"Instagram note shows for a demo"`.
  - host-actions: `"pickMessage is one line ≤ 120 chars"`.
  - The existing june_ui_guide prompt test stays < 8,000.
- [ ] **Step 2: Run them and confirm they fail.**
      `JUNE_DB=june_t3 scripts/dc npx vitest run ui/src src/card`.
- [ ] **Step 3: Implement.**
  - Picker tap: `callServerTool(june_format, {pick})`, then `sendMessage(pickMessage(format))`.
  - When `offerDefault` and the tapped format equals `lastPick`, show "Make <label> your default? Yes / Not
    yet". Yes sends `{makeDefault: true, pick}`; Not yet sends `{snooze: true}`.
  - Frame chip change: `callServerTool(june_format, {frame:{format, platform, aspect, resolution}, draftId})`,
    then update the view.
  - Make: `june_make {confirm:false}` shows the credits; Confirm sends `confirm:true`; then poll
    `june_make_status` as `ReelActions` does today.
  - Change chip: `sendMessage("Let's pick a different format.")`.
  - The AI label hint ("Label it as AI on Instagram if it looks real.") shows on Instagram when there are
    `ai` beats or slides.
  - Trim the prompt examples if the new props push june_ui_guide over 8,000.
  - Add visual scenarios `picker`, `pickeroffer`, `demox`, `podcastboth`, `diagram`, `carousel`,
    `madeimages`, with stills at dark-720 and light-390.
- [ ] **Step 4: Run the check, build the card (`scripts/dc npm run build:ui`), and shoot the new stills**
      (`OUT=<dir> ONLY=<name> tests/visual/run.sh`). Look at each still before handing back. Commit
      `feat(card): format picker, plan views, frame chips and Make per platform`.

### Task 4: june_make: AI shots and images in each platform's frame

**Files:**

- Modify: `src/reels/higgsfield.ts`, `src/reels/tools.ts`
- Modify: `src/mcp/server.ts`: only the Reel tool registrations
  - register `june_make` and `june_make_status` for the model and the card;
  - turn `june_make_reel` and `june_reel_status` into card-only aliases.
- Modify: `src/card/index.ts`: add CSP `resourceDomains` from one constant `HIGGSFIELD_MEDIA_DOMAINS` in
  higgsfield.ts (keep any domain already used; the lead adds the live one after verification)
- Test: `src/reels/reels.test.ts`

**Interfaces:**

- Consumes:
  - `MakeInput`, `MakeStatusInput`, `MakeJobOutput`, `MAKE_TOOL_NAMES`;
  - `Draft.plan` as stored by Task 1 (`{video: VideoPlan}` or `{image: ImagePlan}` with frames filled in);
  - `frameFor` as a fallback;
  - `MediaItem`.
- Produces:
  - `juneMake(ctx, input, deps?)` and `juneMakeStatus(ctx, input, deps?)`, returning `MakeJobOutput`;
  - finished media appended to `drafts.media`.
  - **Job storage:** use `drafts.reel_job_id` holding entries `platform:kind:index:jobId`, joined with the
    existing `joinJobIds`/`splitJobIds`. No new migration.

- [ ] **Step 1: Write the failing tests** with the fake connected-tool deps already used in `reels.test.ts`.
  - `"estimates a demo's ai beats for X with aspect_ratio 16:9 and the frame's resolution"`: assert the
    `generate_video` (or estimate) args `params.aspect_ratio === "16:9"` and
    `params.resolution === "720p"`, and only the `ai` beats are sent.
  - `"makes for Instagram in the Instagram frame (9:16)"`.
  - `"no ai beats: says everything is filmed by the creator, calls nothing"`: the message contains
    `"filmed or recorded by you"`, and there are zero deps calls.
  - `"makes images with generate_image at 4:5 and 2k"`: `params.model === "nano_banana_pro"` and
    `params.aspect_ratio === "4:5"`.
  - `"confirm:false never submits"`.
  - `"status saves finished media items with platform and index"`.
  - `"june_make_reel alias still makes an old reel draft at 9:16"`.
  - `"needs_connect when Higgsfield isn't connected"`.
- [ ] **Step 2: Run them and confirm they fail.**
      `JUNE_DB=june_t4 scripts/dc npx vitest run src/reels`.
- [ ] **Step 3: Implement.**
  - In `higgsfield.ts`, add `HIGGSFIELD.imageTool = "generate_image"` and
    `HIGGSFIELD.imageModel = "nano_banana_pro"`.
  - Add `imageArgs(slide prompt, frame, getCost)` returning
    `{params:{model, prompt, aspect_ratio, resolution, get_cost?}}`.
  - Video `clipParams` takes the frame's aspect and resolution instead of the constants.
  - The clip seconds for a beat are the next beat's `at` minus this `at`, or `seconds` minus `at` for the
    last beat, clamped to 4–15.
  - These argument names come from third-party docs (R§7). Keep them in this one file; the lead verifies
    them live.
- [ ] **Step 4: Run the check and confirm it passes.** Commit
      `feat(make): june_make for AI shots and images in each platform's frame`.

### After the tasks (the lead)

1. Merge Tasks 1–4 into `feat/content-formats` and resolve the `server.ts` regions.
2. Run the full check.
3. Run the live Higgsfield check: free `tools/list` and `models_explore` once the creator has connected
   Higgsfield locally. Fix the argument names and CSP domains.
4. Run the local build, then test on ngrok with the creator.
5. Open the PR into dev. Deploy only with the creator's go.
