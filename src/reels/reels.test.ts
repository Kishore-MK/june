import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { type ConnectedToolResult, NotConnectedError } from "@/connect";
import {
  CardMeta,
  type DraftInput,
  type Format,
  type ImagePlan,
  ReelPlan,
  type VideoPlan,
} from "@/core/contracts";
import { drafts } from "@/db/schema";
import {
  cleanupCreators,
  closeDb,
  hasDb,
  makeCreator,
  makeCtx,
  TEST_DASHBOARD_URL,
  testDb,
} from "@/mcp/__fixtures__/harness";
import type { JuneDb, ToolResult } from "@/mcp/ctx";
import { juneRemember } from "@/mcp/tools/remember";
import { juneShow } from "@/mcp/tools/show";
import {
  beatClips,
  generateArgs,
  HIGGSFIELD,
  HIGGSFIELD_MEDIA_DOMAINS,
  imageArgs,
  jobEntry,
  normalizeStatus,
  parseJob,
  parseJobEntry,
  REEL_FRAME,
  reelClips,
  reelPrompt,
  shapeOf,
  slideImages,
  videoFrame,
} from "./higgsfield";
import { reelHasAiVideo } from "./schemas";
import { juneMake, juneMakeReel, juneMakeStatus, juneReelStatus, type ReelDeps } from "./tools";

const SHOTS_PLAN: ReelPlan = {
  hook: "41 failed pours. Then this.",
  shots: [
    { prompt: "Close-up of milk pouring into espresso, soft morning light", seconds: 4 },
    { prompt: "Rosetta forms on the crema, slow motion", seconds: 6, onScreenText: "Attempt #42" },
  ],
  caption: "Attempt #42.\n\n#homecafe #latteart",
  audio: "Soft lo-fi beat",
};

const BROLL_PLAN: ReelPlan = {
  hook: "The $2 upgrade your latte is missing",
  caption: "Cinnamon on the foam. That's it.",
  aroll: [
    { line: "Stop buying syrups.", seconds: 3 },
    { line: "Do this instead.", seconds: 4 },
  ],
  broll: [
    { shot: "Me shaking cinnamon on foam", seconds: 3, source: "film" },
    {
      shot: "Cinnamon dust falling in slow motion",
      seconds: 5,
      source: "ai",
      prompt: "Macro slow motion of cinnamon dust falling onto latte foam, warm light, 9:16",
      onScreenText: "$2",
    },
    {
      shot: "Syrup bottles sliding off a shelf",
      seconds: 3,
      source: "ai",
      prompt: "Syrup bottles sliding off a cafe shelf, playful, vertical",
    },
  ],
  references: [
    { title: "Top home cafe reel", url: "https://www.instagram.com/reel/abc", why: "Same hook" },
  ],
};

function text(t: string): ConnectedToolResult {
  return { content: [{ type: "text", text: t }] };
}

describe("ReelPlan", () => {
  it("accepts an older shots plan and a newer A-roll/B-roll plan", () => {
    expect(ReelPlan.safeParse(SHOTS_PLAN).success).toBe(true);
    expect(ReelPlan.safeParse(BROLL_PLAN).success).toBe(true);
  });

  it("rejects an AI B-roll shot without a prompt, an empty plan, and non-http references", () => {
    const noPrompt = { ...BROLL_PLAN, broll: [{ shot: "x", seconds: 3, source: "ai" }] };
    expect(ReelPlan.safeParse(noPrompt).success).toBe(false);
    expect(ReelPlan.safeParse({ hook: "h", caption: "c" }).success).toBe(false);
    const badRef = {
      ...BROLL_PLAN,
      references: [{ title: "t", url: "javascript:alert(1)", why: "" }],
    };
    expect(ReelPlan.safeParse(badRef).success).toBe(false);
    const longShot = { ...SHOTS_PLAN, shots: [{ prompt: "p", seconds: 16 }] };
    expect(ReelPlan.safeParse(longShot).success).toBe(false);
    expect(ReelPlan.safeParse({ ...SHOTS_PLAN, hook: "h".repeat(121) }).success).toBe(false);
  });

  it("knows when there is something for Higgsfield to make", () => {
    expect(reelHasAiVideo(SHOTS_PLAN)).toBe(true);
    expect(reelHasAiVideo(BROLL_PLAN)).toBe(true);
    expect(reelHasAiVideo({ broll: [{ source: "film" }] })).toBe(false);
  });
});

describe("Higgsfield mapping", () => {
  it("builds one timed 9:16 prompt from shots", () => {
    const prompt = reelPrompt(SHOTS_PLAN);
    expect(prompt).toContain("Vertical 9:16");
    expect(prompt).toContain("0–4s: Close-up of milk pouring");
    expect(prompt).toContain(
      '4–10s: Rosetta forms on the crema, slow motion On-screen text: "Attempt #42".',
    );
    const [clip] = reelClips(SHOTS_PLAN);
    expect(generateArgs(clip as never, REEL_FRAME, true)).toMatchObject({
      params: {
        model: HIGGSFIELD.model,
        aspect_ratio: "9:16",
        duration: 10,
        count: 1,
        get_cost: true,
      },
    });
  });

  it("scales a long plan to the model's maximum", () => {
    const long = { ...SHOTS_PLAN, shots: [1, 2, 3].map(() => ({ prompt: "p", seconds: 10 })) };
    const [clip] = reelClips(long);
    expect(clip?.seconds).toBe(HIGGSFIELD.maxSeconds);
    expect(clip?.prompt).toContain("10–15s: p");
  });

  it("makes each AI B-roll shot its own clip and skips filmed ones", () => {
    const clips = reelClips(BROLL_PLAN);
    expect(clips).toHaveLength(2);
    expect(clips[0]?.prompt).toContain("Macro slow motion of cinnamon");
    expect(clips[0]?.prompt).toContain('"$2"');
    expect(clips[1]?.seconds).toBe(HIGGSFIELD.minSeconds); // 3 s clamped up to the model's minimum
  });

  it("parses job results defensively and logs only shapes", () => {
    expect(
      parseJob({ content: [], structuredContent: { job: { id: "j1", status: "in_progress" } } }),
    ).toMatchObject({
      jobId: "j1",
      status: "running",
    });
    expect(
      parseJob(
        text('{"job_id":"j2","status":"completed","result_url":"https://cdn.higgsfield.ai/v.mp4"}'),
      ),
    ).toMatchObject({ jobId: "j2", status: "done", resultUrl: "https://cdn.higgsfield.ai/v.mp4" });
    expect(parseJob(text('{"cost": 12}')).credits).toBe(12);
    expect(parseJob(text("not json")).jobId).toBeNull();
    expect(normalizeStatus("nsfw")).toBe("failed");
    expect(normalizeStatus("queued")).toBe("queued");
    const shape = shapeOf({
      content: [{ type: "text", text: "secret" }],
      structuredContent: { token: "x" },
    });
    expect(shape).not.toContain("secret");
    expect(shape).toContain("token");
  });
});

function success<T>(r: ToolResult<T>): T {
  if (r.isError) throw new Error(`expected success, got: ${r.content[0]?.text}`);
  return r.structuredContent;
}

function errorText<T>(r: ToolResult<T>): string {
  if (!r.isError) throw new Error("expected an error result");
  return r.content[0]?.text ?? "";
}

const DRAFT: DraftInput = {
  format: "text",
  xText: "Cinnamon > syrup. Fight me.",
  trend: "evergreen",
  why: "Spicy takes win",
  score: 7,
};

/** A fake Higgsfield: answers by tool name, records every call. */
function fakeHiggsfield(
  answers: Record<string, (args: Record<string, unknown>) => ConnectedToolResult>,
) {
  const calls: { tool: string; args: Record<string, unknown> }[] = [];
  const deps: ReelDeps = {
    callConnectedTool: vi.fn(async (_c, _p, tool, args) => {
      calls.push({ tool, args });
      const answer = answers[tool];
      if (!answer)
        return { isError: true, content: [{ type: "text", text: `Unknown tool: ${tool}` }] };
      return answer(args);
    }),
    log: () => {},
  };
  return { deps, calls };
}

/**
 * Stores a draft row directly, as june_show does: "" for a platform the idea is not for, and for
 * a format idea `plan` = { video } or { image } with the frames filled in per platform.
 */
async function insertDraft(
  db: JuneDb,
  creatorId: string,
  d: {
    xText?: string;
    igCaption?: string;
    format?: Format;
    plan?: { video: VideoPlan } | { image: ImagePlan };
    reel?: ReelPlan;
    media?: unknown[];
  },
): Promise<string> {
  const [row] = await db
    .insert(drafts)
    .values({
      creatorId,
      xText: d.xText ?? "",
      igCaption: d.igCaption ?? "",
      format: d.format ?? null,
      plan: (d.plan as Record<string, unknown> | undefined) ?? null,
      reel: (d.reel as Record<string, unknown> | undefined) ?? null,
      media: (d.media as Record<string, unknown>[] | undefined) ?? null,
      trend: "evergreen",
      why: "Demos win on X",
      score: 8,
      status: "shown",
      idemKey: randomUUID(),
    })
    .returning({ id: drafts.id });
  if (!row) throw new Error("draft insert failed");
  return row.id;
}

afterAll(async () => {
  if (!hasDb) return;
  await cleanupCreators(testDb());
  await closeDb();
});

describe.skipIf(!hasDb)("june_show + june_remember with a Reel", () => {
  const db = testDb();

  it("stores the video plan and returns it (and a saved video) in the card meta", async () => {
    const creator = await makeCreator(db);
    const ctx = makeCtx(db, creator);
    const idea: DraftInput = {
      format: "demo_video",
      xText: "I tried to break my own support agent.",
      igCaption: "Trying to break my agent. #ai",
      trend: "evergreen",
      why: "Demos win on X",
      score: 8,
      video: DEMO_PLAN,
    };
    const first = await juneShow(ctx, { drafts: [idea] });
    if (first.isError) throw new Error(`show failed: ${first.content[0]?.text}`);
    const id = first.structuredContent.draftIds[0] ?? "";
    const [row] = await db.select().from(drafts).where(eq(drafts.id, id));
    expect((row?.plan as { video: VideoPlan } | null)?.video.beats).toEqual(DEMO_PLAN.beats);
    expect(row?.reel).toBeNull();

    success(
      await juneRemember(ctx, {
        kind: "reel_video",
        draftId: id,
        videoUrl: "https://cdn.higgsfield.ai/a.mp4",
      }),
    );
    // Shown again (the same idea): the plan and the video come back.
    const again = await juneShow(ctx, { drafts: [idea] });
    if (again.isError) throw new Error("show failed");
    const meta = CardMeta.parse(again._meta);
    expect(meta.drafts[0]?.id).toBe(id);
    expect(meta.drafts[0]?.video?.beats).toEqual(DEMO_PLAN.beats);
    expect(meta.drafts[0]?.videoUrl).toBe("https://cdn.higgsfield.ai/a.mp4");

    // A legacy reel from Claude is refused: older Reel rows are made with june_make_reel below.
    const { format: _, ...noFormat } = DRAFT;
    const legacy = await juneShow(ctx, { drafts: [{ ...noFormat, reel: BROLL_PLAN }] });
    expect(errorText(legacy)).toContain("reel is for older drafts");
  });

  it("reel_video: http(s) only, ≤ 2048 chars, and only on the creator's own draft", async () => {
    const a = await makeCreator(db);
    const b = await makeCreator(db);
    const shown = await juneShow(makeCtx(db, a), { drafts: [DRAFT] });
    if (shown.isError) throw new Error("show failed");
    const id = shown.structuredContent.draftIds[0] ?? "";
    expect(
      errorText(
        await juneRemember(makeCtx(db, a), {
          kind: "reel_video",
          draftId: id,
          videoUrl: "ftp://x/v.mp4",
        }),
      ),
    ).toContain("videoUrl");
    expect(
      errorText(
        await juneRemember(makeCtx(db, a), {
          kind: "reel_video",
          draftId: id,
          videoUrl: `https://x.test/${"a".repeat(2050)}`,
        }),
      ),
    ).toContain("june_remember");
    expect(
      errorText(
        await juneRemember(makeCtx(db, b), {
          kind: "reel_video",
          draftId: id,
          videoUrl: "https://x.test/v.mp4",
        }),
      ),
    ).toContain("No draft with that draftId");
    const [row] = await db.select().from(drafts).where(eq(drafts.id, id));
    expect(row?.videoUrl).toBeNull();
  });
});

describe.skipIf(!hasDb)("june_make_reel / june_reel_status", () => {
  const db = testDb();

  /** An older Reel draft, stored the way june_show stored it before formats (no format, no plan). */
  async function reelDraft(plan: ReelPlan = BROLL_PLAN) {
    const creator = await makeCreator(db);
    const ctx = makeCtx(db, creator);
    const id = await insertDraft(db, creator.id, {
      xText: DRAFT.xText,
      igCaption: plan.caption,
      reel: plan,
    });
    return { ctx, creator, id };
  }

  it("estimates the cost with estimate_video_cost, and falls back to get_cost", async () => {
    const { ctx, id } = await reelDraft();
    const hf = fakeHiggsfield({ estimate_video_cost: () => text('{"cost": 6}') });
    const out = success(await juneMakeReel(ctx, { draftId: id, confirm: false }, hf.deps));
    expect(out).toMatchObject({ state: "estimate", credits: 12, clips: 2 });
    expect(hf.calls.every((c) => c.tool === "estimate_video_cost")).toBe(true);

    const old = fakeHiggsfield({ generate_video: () => text('{"cost": 5}') });
    const out2 = success(await juneMakeReel(ctx, { draftId: id, confirm: false }, old.deps));
    expect(out2.credits).toBe(10);
    expect(old.calls.find((c) => c.tool === "generate_video")?.args).toMatchObject({
      params: { get_cost: true },
    });
  });

  it("starts the clips, stores the job ids, then saves the video when done", async () => {
    const { ctx, id } = await reelDraft();
    let n = 0;
    const hf = fakeHiggsfield({
      generate_video: () => text(`{"id":"job-${++n}","status":"queued"}`),
      job_status: (args) =>
        text(
          JSON.stringify({
            status: "completed",
            result_url: `https://cdn.higgsfield.ai/${String(args.job_id)}.mp4`,
          }),
        ),
    });
    expect(success(await juneMakeReel(ctx, { draftId: id, confirm: true }, hf.deps))).toMatchObject(
      {
        state: "queued",
        clips: 2,
      },
    );
    const [row] = await db.select().from(drafts).where(eq(drafts.id, id));
    expect(row).toMatchObject({ reelJobId: "job-1,job-2", reelStatus: "queued" });
    // A second tap while it runs never starts (or pays for) another job.
    success(await juneMakeReel(ctx, { draftId: id, confirm: true }, hf.deps));
    expect(hf.calls.filter((c) => c.tool === "generate_video")).toHaveLength(2);

    const done = success(await juneReelStatus(ctx, { draftId: id }, hf.deps));
    expect(done).toMatchObject({
      state: "done",
      videoUrl: "https://cdn.higgsfield.ai/job-1.mp4",
      videoUrls: ["https://cdn.higgsfield.ai/job-1.mp4", "https://cdn.higgsfield.ai/job-2.mp4"],
    });
    const [after] = await db.select().from(drafts).where(eq(drafts.id, id));
    expect(after).toMatchObject({
      videoUrl: "https://cdn.higgsfield.ai/job-1.mp4",
      reelStatus: "done",
    });
  });

  it("keeps waiting while running, falls back to jobs_wait, and records a failure", async () => {
    const { ctx, id } = await reelDraft(SHOTS_PLAN);
    let status = "in_progress";
    const hf = fakeHiggsfield({
      generate_video: () => text('{"job_id":"j9"}'),
      jobs_wait: () => text(JSON.stringify({ jobs: [{ id: "j9", status }] })),
    });
    success(await juneMakeReel(ctx, { draftId: id, confirm: true }, hf.deps));
    expect(success(await juneReelStatus(ctx, { draftId: id }, hf.deps)).state).toBe("running");
    status = "nsfw";
    expect(success(await juneReelStatus(ctx, { draftId: id }, hf.deps))).toMatchObject({
      state: "failed",
      reason: "Higgsfield blocked this video.",
    });
    const [row] = await db.select().from(drafts).where(eq(drafts.id, id));
    expect(row?.reelStatus).toBe("failed");
  });

  it("says where to connect Higgsfield when it isn't connected", async () => {
    const { ctx, id } = await reelDraft();
    const deps: ReelDeps = {
      callConnectedTool: async () => {
        throw new NotConnectedError("higgsfield");
      },
      log: () => {},
    };
    expect(success(await juneMakeReel(ctx, { draftId: id, confirm: false }, deps))).toMatchObject({
      state: "needs_connect",
      needsConnect: "higgsfield",
      url: TEST_DASHBOARD_URL,
    });
  });

  it("only works on the creator's own draft with a plan", async () => {
    const { id } = await reelDraft();
    const other = makeCtx(db, await makeCreator(db));
    const hf = fakeHiggsfield({});
    expect(
      errorText(await juneMakeReel(other, { draftId: id, confirm: false }, hf.deps)),
    ).toContain("No draft with that draftId");
    expect(errorText(await juneReelStatus(other, { draftId: id }, hf.deps))).toContain("No draft");
    expect(
      errorText(await juneMakeReel(other, { draftId: "nope", confirm: true }, hf.deps)),
    ).toContain("draftId");
    const filmOnly = await reelDraft({
      hook: "h",
      caption: "c",
      broll: [{ shot: "s", seconds: 3, source: "film" }],
    });
    expect(
      errorText(
        await juneMakeReel(filmOnly.ctx, { draftId: filmOnly.id, confirm: false }, hf.deps),
      ),
    ).toContain("nothing for Higgsfield to make");
    expect(hf.calls).toHaveLength(0);
  });
});

// ---------- june_make: AI beats and slides in each platform's frame (plans/13, plans/14 Task 4) ----------

/** A demo for X and Instagram: AI beats at index 1 (3–8 s) and 3 (20–30 s); the rest is the creator's. */
const DEMO_PLAN: VideoPlan = {
  hook: { say: "I tried to break my own support agent.", onScreen: "Trying to break my agent" },
  frames: { x: { aspect: "16:9", resolution: "720p" } },
  seconds: 40,
  beats: [
    { at: 0, say: "Attempt one: the parcel never came.", show: "Chat on screen", source: "screen" },
    {
      at: 3,
      show: "A parcel on a doorstep",
      source: "ai",
      prompt: "A cardboard parcel on a rainy doorstep, slow push-in, stylized",
      onScreen: "Attempt one",
    },
    { at: 8, say: "Attempt two: I get angry.", show: "Chat on screen", source: "screen" },
    {
      at: 20,
      show: "A tiny robot under storm clouds",
      source: "ai",
      prompt: "A tiny paper robot under storm clouds, claymation",
    },
    { at: 30, say: "A good agent knows when to say no.", show: "Me to camera", source: "film" },
    { at: 38, show: "End card", source: "graphic" },
  ],
  ending: "A good agent knows when to say no.",
};

const FILMED_PLAN: VideoPlan = {
  ...DEMO_PLAN,
  beats: DEMO_PLAN.beats.filter((b) => b.source !== "ai"),
};

const CAROUSEL_PLAN: ImagePlan = {
  takeaway: "Every agent needs a refusal path",
  frames: { instagram: { aspect: "4:5", resolution: "2k" } },
  slides: [
    {
      headline: "Your agent will be tested",
      visual: "Bold title, one orange accent",
      source: "ai",
      prompt: 'Title slide, bold sans serif words "Your agent will be tested", one orange accent',
    },
    { headline: "The real refund log", visual: "My dashboard", source: "screenshot" },
    {
      headline: "Send this to your team",
      visual: "End slide",
      source: "ai",
      prompt: 'End slide with the words "Send this to your team", one orange accent',
    },
  ],
};

const paramsOf = (c: { args: Record<string, unknown> }) =>
  (c.args.params ?? {}) as Record<string, unknown>;

describe("Higgsfield mapping for beats and slides", () => {
  it("makes one clip per ai beat, timed to the next beat and clamped to 4–15 s", () => {
    const clips = beatClips(DEMO_PLAN, { aspect: "16:9", resolution: "720p" });
    expect(clips.map((c) => [c.index, c.seconds])).toEqual([
      [1, 5],
      [3, 10],
    ]);
    expect(clips[0]?.prompt).toContain("16:9");
    expect(clips[0]?.prompt).toContain("A cardboard parcel on a rainy doorstep");
    expect(clips[0]?.prompt).toContain('"Attempt one"');
    expect(clips.map((c) => c.prompt).join(" ")).not.toContain("Chat on screen");

    const ai = (at: number) => ({ at, show: "s", source: "ai" as const, prompt: `p${at}` });
    const timing: VideoPlan = {
      ...DEMO_PLAN,
      seconds: 60,
      beats: [ai(0), ai(2), ai(10), ai(58)],
    };
    // 0→2: 2 s → 4 · 2→10: 8 s · 10→58: 48 s → 15 · last 58→60: 2 s → 4
    expect(beatClips(timing, REEL_FRAME).map((c) => c.seconds)).toEqual([4, 8, 15, 4]);
  });

  it("sends video in the frame, moving only what the model can't take", () => {
    expect(videoFrame({ aspect: "16:9", resolution: "1080p" })).toEqual({
      frame: { aspect: "16:9", resolution: "1080p" },
      changes: [],
    });
    const moved = videoFrame({ aspect: "4:5", resolution: "4k" });
    expect(moved.frame).toEqual({ aspect: "3:4", resolution: "1080p" });
    expect(moved.changes).toHaveLength(2);
    const [clip] = beatClips(DEMO_PLAN, { aspect: "16:9", resolution: "1080p" });
    expect(generateArgs(clip as never, { aspect: "16:9", resolution: "1080p" }, false)).toEqual({
      params: expect.objectContaining({
        model: HIGGSFIELD.model,
        aspect_ratio: "16:9",
        resolution: "1080p",
        duration: 5,
      }),
    });
  });

  it("builds generate_image args with the frame's aspect and resolution", () => {
    expect(imageArgs("a diagram", { aspect: "4:5", resolution: "2k" }, true)).toEqual({
      params: {
        model: "nano_banana_pro",
        prompt: "a diagram",
        aspect_ratio: "4:5",
        resolution: "2k",
        count: 1,
        get_cost: true,
      },
    });
    expect(
      imageArgs("a diagram", { aspect: "16:9", resolution: "4k" }, false).params,
    ).not.toHaveProperty("get_cost");
    expect(slideImages(CAROUSEL_PLAN).map((s) => s.index)).toEqual([0, 2]);
  });

  it("stores job entries as platform:kind:index:jobId and reads them back", () => {
    const entry = jobEntry({ platform: "x", kind: "video", index: 3, jobId: "a:b,c" });
    expect(entry).toBe("x:video:3:a:bc");
    expect(parseJobEntry(entry)).toEqual({ platform: "x", kind: "video", index: 3, jobId: "a:bc" });
    expect(parseJobEntry("job-1")).toBeNull(); // an older Reel's plain job id
  });

  it("lists only https origins as media domains, and the card's CSP allows them", async () => {
    const { cardResourceMeta, HOST_FONT_ORIGIN } = await import("@/card");
    for (const d of HIGGSFIELD_MEDIA_DOMAINS) expect(d).toMatch(/^https:\/\/[a-z0-9.-]+$/);
    expect(cardResourceMeta().ui.csp.resourceDomains).toEqual([
      HOST_FONT_ORIGIN,
      ...HIGGSFIELD_MEDIA_DOMAINS,
    ]);
  });
});

describe.skipIf(!hasDb)("june_make / june_make_status", () => {
  const db = testDb();

  async function demoDraft(plan: VideoPlan = DEMO_PLAN, platforms: "x" | "both" = "both") {
    const creator = await makeCreator(db);
    const ctx = makeCtx(db, creator);
    const id = await insertDraft(db, creator.id, {
      format: "demo_video",
      xText: "I tried to break my own support agent.",
      ...(platforms === "both" ? { igCaption: "Trying to break my agent. #ai" } : {}),
      plan: { video: plan },
    });
    return { ctx, id };
  }

  async function carouselDraft(plan: ImagePlan = CAROUSEL_PLAN) {
    const creator = await makeCreator(db);
    const ctx = makeCtx(db, creator);
    const id = await insertDraft(db, creator.id, {
      format: "carousel",
      igCaption: "Every agent needs a refusal path.",
      plan: { image: plan },
    });
    return { ctx, id };
  }

  const row = async (id: string) => (await db.select().from(drafts).where(eq(drafts.id, id)))[0];

  it("estimates a demo's ai beats for X with aspect_ratio 16:9 and the frame's resolution", async () => {
    const { ctx, id } = await demoDraft();
    const hf = fakeHiggsfield({ estimate_video_cost: () => text('{"cost": 7}') });
    const out = success(
      await juneMake(ctx, { draftId: id, platform: "x", confirm: false }, hf.deps),
    );
    expect(out).toMatchObject({
      state: "estimate",
      platform: "x",
      kind: "video",
      credits: 14,
      clips: 2,
      seconds: 15,
    });
    expect(hf.calls.map((c) => c.tool)).toEqual(["estimate_video_cost", "estimate_video_cost"]);
    for (const c of hf.calls) {
      expect(paramsOf(c)).toMatchObject({
        model: "seedance_2_0",
        aspect_ratio: "16:9",
        resolution: "720p",
      });
    }
    expect(hf.calls.map((c) => paramsOf(c).duration)).toEqual([5, 10]);
    const prompts = hf.calls.map((c) => String(paramsOf(c).prompt));
    expect(prompts[0]).toContain("parcel");
    expect(prompts[1]).toContain("paper robot");

    // The frame's resolution, whatever it is.
    const hd = await demoDraft({
      ...DEMO_PLAN,
      frames: { x: { aspect: "16:9", resolution: "1080p" } },
    });
    const hf2 = fakeHiggsfield({ estimate_video_cost: () => text('{"cost": 9}') });
    success(await juneMake(hd.ctx, { draftId: hd.id, platform: "x", confirm: false }, hf2.deps));
    expect(hf2.calls.every((c) => paramsOf(c).resolution === "1080p")).toBe(true);
  });

  it("makes for Instagram in the Instagram frame (9:16)", async () => {
    // No instagram frame on the plan: June's recommendation for a demo on Instagram (9:16).
    const { ctx, id } = await demoDraft();
    let n = 0;
    const hf = fakeHiggsfield({
      generate_video: () => text(`{"id":"job-${++n}","status":"queued"}`),
    });
    const out = success(
      await juneMake(ctx, { draftId: id, platform: "instagram", confirm: true }, hf.deps),
    );
    expect(out).toMatchObject({ state: "queued", platform: "instagram", kind: "video", clips: 2 });
    for (const c of hf.calls) {
      expect(c.tool).toBe("generate_video");
      expect(paramsOf(c)).toMatchObject({ aspect_ratio: "9:16", resolution: "720p" });
      expect(paramsOf(c)).not.toHaveProperty("get_cost");
    }
    expect((await row(id))?.reelJobId).toBe("instagram:video:1:job-1,instagram:video:3:job-2");

    // Making it for X too adds its own jobs (16:9) without losing Instagram's.
    success(await juneMake(ctx, { draftId: id, platform: "x", confirm: true }, hf.deps));
    expect(paramsOf(hf.calls[2] ?? { args: {} }).aspect_ratio).toBe("16:9");
    expect((await row(id))?.reelJobId).toBe(
      "instagram:video:1:job-1,instagram:video:3:job-2,x:video:1:job-3,x:video:3:job-4",
    );

    // A second tap while they're being made never starts (or pays for) more jobs.
    const again = success(
      await juneMake(ctx, { draftId: id, platform: "instagram", confirm: true }, hf.deps),
    );
    expect(again.state).toBe("queued");
    expect(hf.calls).toHaveLength(4);
  });

  it("no ai beats: says everything is filmed by the creator, calls nothing", async () => {
    const { ctx, id } = await demoDraft(FILMED_PLAN);
    const hf = fakeHiggsfield({});
    for (const confirm of [false, true]) {
      const msg = errorText(await juneMake(ctx, { draftId: id, platform: "x", confirm }, hf.deps));
      expect(msg).toContain("filmed or recorded by you");
    }
    const shots = await carouselDraft({
      ...CAROUSEL_PLAN,
      slides: CAROUSEL_PLAN.slides.map((s) => ({
        headline: s.headline,
        visual: s.visual,
        source: "screenshot" as const,
      })),
    });
    expect(
      errorText(
        await juneMake(
          shots.ctx,
          { draftId: shots.id, platform: "instagram", confirm: true },
          hf.deps,
        ),
      ),
    ).toContain("by you");
    expect(hf.calls).toHaveLength(0);
  });

  it("makes images with generate_image at 4:5 and 2k", async () => {
    const { ctx, id } = await carouselDraft();
    let n = 0;
    const hf = fakeHiggsfield({
      generate_image: (args) =>
        (args.params as Record<string, unknown>).get_cost
          ? text('{"cost": 2}')
          : text(`{"id":"img-${++n}","status":"queued"}`),
    });
    const est = success(
      await juneMake(ctx, { draftId: id, platform: "instagram", confirm: false }, hf.deps),
    );
    expect(est).toMatchObject({ state: "estimate", kind: "image", images: 2, credits: 4 });
    expect(hf.calls).toHaveLength(2);
    for (const c of hf.calls) {
      expect(c.tool).toBe("generate_image");
      expect(paramsOf(c)).toMatchObject({
        model: "nano_banana_pro",
        aspect_ratio: "4:5",
        resolution: "2k",
        get_cost: true,
      });
    }
    expect(String(paramsOf(hf.calls[1] ?? { args: {} }).prompt)).toContain(
      "Send this to your team",
    );

    const started = success(
      await juneMake(ctx, { draftId: id, platform: "instagram", confirm: true }, hf.deps),
    );
    expect(started).toMatchObject({ state: "queued", kind: "image", images: 2 });
    expect((await row(id))?.reelJobId).toBe("instagram:image:0:img-1,instagram:image:2:img-2");
  });

  it("confirm:false never submits", async () => {
    // No estimate tool on this server: the cost comes from generate_video with get_cost.
    const { ctx, id } = await demoDraft();
    const hf = fakeHiggsfield({ generate_video: () => text('{"cost": 3}') });
    const out = success(
      await juneMake(ctx, { draftId: id, platform: "x", confirm: false }, hf.deps),
    );
    expect(out).toMatchObject({ state: "estimate", credits: 6 });
    const generated = hf.calls.filter((c) => c.tool === "generate_video");
    expect(generated).toHaveLength(2);
    expect(generated.every((c) => paramsOf(c).get_cost === true)).toBe(true);
    // The missing estimate tool is asked once, not once per clip.
    expect(hf.calls.filter((c) => c.tool === "estimate_video_cost")).toHaveLength(1);
    expect(await row(id)).toMatchObject({ reelJobId: null, media: null });
  });

  it("status saves finished media items with platform and index", async () => {
    const { ctx, id } = await demoDraft();
    let n = 0;
    const done = new Set<string>(["job-1"]);
    const hf = fakeHiggsfield({
      generate_video: () => text(`{"id":"job-${++n}","status":"queued"}`),
      job_status: (args) => {
        const job = String(args.job_id);
        return text(
          done.has(job)
            ? JSON.stringify({
                status: "completed",
                result_url: `https://media.example.test/${job}.mp4`,
              })
            : JSON.stringify({ status: "in_progress" }),
        );
      },
    });
    success(await juneMake(ctx, { draftId: id, platform: "x", confirm: true }, hf.deps));

    const first = success(await juneMakeStatus(ctx, { draftId: id, platform: "x" }, hf.deps));
    const one = {
      kind: "video",
      url: "https://media.example.test/job-1.mp4",
      platform: "x",
      index: 1,
    };
    expect(first).toMatchObject({ state: "running", platform: "x", media: [one] });
    expect(await row(id)).toMatchObject({ media: [one], reelJobId: "x:video:3:job-2" });

    done.add("job-2");
    const two = {
      kind: "video",
      url: "https://media.example.test/job-2.mp4",
      platform: "x",
      index: 3,
    };
    const second = success(await juneMakeStatus(ctx, { draftId: id, platform: "x" }, hf.deps));
    expect(second).toMatchObject({ state: "done", media: [one, two] });
    expect(second.reason).toBeUndefined();
    expect(await row(id)).toMatchObject({ media: [one, two], reelJobId: null });

    // Made already: status and Make answer from the draft, without calling Higgsfield again.
    const calls = hf.calls.length;
    expect(
      success(await juneMakeStatus(ctx, { draftId: id, platform: "x" }, hf.deps)),
    ).toMatchObject({
      state: "done",
      media: [one, two],
    });
    expect(
      success(await juneMake(ctx, { draftId: id, platform: "x", confirm: true }, hf.deps)),
    ).toMatchObject({
      state: "done",
      media: [one, two],
    });
    expect(hf.calls).toHaveLength(calls);
    // Nothing was made for Instagram yet.
    expect(
      errorText(await juneMakeStatus(ctx, { draftId: id, platform: "instagram" }, hf.deps)),
    ).toContain("june_make");
  });

  it("reports a failed shot, and the next Make makes only that one", async () => {
    const { ctx, id } = await demoDraft();
    let n = 0;
    const hf = fakeHiggsfield({
      generate_video: () => text(`{"id":"job-${++n}","status":"queued"}`),
      estimate_video_cost: () => text('{"cost": 7}'),
      job_status: (args) =>
        text(
          args.job_id === "job-1"
            ? JSON.stringify({
                status: "completed",
                result_url: "https://media.example.test/a.mp4",
              })
            : JSON.stringify({ status: "failed" }),
        ),
    });
    success(await juneMake(ctx, { draftId: id, platform: "x", confirm: true }, hf.deps));
    const out = success(await juneMakeStatus(ctx, { draftId: id, platform: "x" }, hf.deps));
    expect(out).toMatchObject({ state: "done", reason: expect.stringContaining("1 shot failed") });
    expect(out.media).toHaveLength(1);
    const retry = success(
      await juneMake(ctx, { draftId: id, platform: "x", confirm: false }, hf.deps),
    );
    expect(retry).toMatchObject({ state: "estimate", clips: 1, credits: 7 });
  });

  it("saves an image Higgsfield returns at once, without polling", async () => {
    const { ctx, id } = await carouselDraft();
    let n = 0;
    const hf = fakeHiggsfield({
      generate_image: () =>
        text(
          JSON.stringify({
            id: `img-${++n}`,
            status: "completed",
            result_url: `https://media.example.test/img-${n}.png`,
          }),
        ),
    });
    const out = success(
      await juneMake(ctx, { draftId: id, platform: "instagram", confirm: true }, hf.deps),
    );
    expect(out).toMatchObject({
      state: "done",
      kind: "image",
      media: [
        {
          kind: "image",
          url: "https://media.example.test/img-1.png",
          platform: "instagram",
          index: 0,
        },
        {
          kind: "image",
          url: "https://media.example.test/img-2.png",
          platform: "instagram",
          index: 2,
        },
      ],
    });
    expect((await row(id))?.reelJobId).toBeNull();
  });

  it("june_make_reel alias still makes an old reel draft at 9:16", async () => {
    const creator = await makeCreator(db);
    const ctx = makeCtx(db, creator);
    const id = await insertDraft(db, creator.id, {
      xText: DRAFT.xText,
      igCaption: BROLL_PLAN.caption,
      reel: BROLL_PLAN,
    });
    let n = 0;
    const hf = fakeHiggsfield({
      generate_video: () => text(`{"id":"job-${++n}","status":"queued"}`),
      estimate_video_cost: () => text('{"cost": 4}'),
    });
    success(await juneMakeReel(ctx, { draftId: id, confirm: true }, hf.deps));
    expect(hf.calls.map((c) => paramsOf(c))).toEqual([
      expect.objectContaining({ aspect_ratio: "9:16", resolution: "720p", duration: 5 }),
      expect.objectContaining({ aspect_ratio: "9:16", resolution: "720p", duration: 4 }),
    ]);
    expect(await row(id)).toMatchObject({ reelJobId: "job-1,job-2", reelStatus: "queued" });

    // From chat, june_make makes an older Reel for Instagram the same way; X has no Reel.
    const other = await insertDraft(db, creator.id, {
      igCaption: BROLL_PLAN.caption,
      reel: BROLL_PLAN,
    });
    expect(
      success(
        await juneMake(ctx, { draftId: other, platform: "instagram", confirm: false }, hf.deps),
      ),
    ).toMatchObject({
      state: "estimate",
      platform: "instagram",
      kind: "video",
      credits: 8,
      clips: 2,
    });
    expect(
      errorText(await juneMake(ctx, { draftId: other, platform: "x", confirm: false }, hf.deps)),
    ).toContain('"instagram"');
  });

  it("needs_connect when Higgsfield isn't connected", async () => {
    const { ctx, id } = await demoDraft();
    const deps: ReelDeps = {
      callConnectedTool: async () => {
        throw new NotConnectedError("higgsfield");
      },
      log: () => {},
    };
    expect(
      success(await juneMake(ctx, { draftId: id, platform: "x", confirm: false }, deps)),
    ).toMatchObject({
      state: "needs_connect",
      needsConnect: "higgsfield",
      platform: "x",
      kind: "video",
      url: TEST_DASHBOARD_URL,
    });
  });

  it("refuses another creator's draft, a platform the idea isn't for, and a text post", async () => {
    const { ctx, id } = await demoDraft(DEMO_PLAN, "x");
    const hf = fakeHiggsfield({});
    const stranger = makeCtx(db, await makeCreator(db));
    expect(
      errorText(await juneMake(stranger, { draftId: id, platform: "x", confirm: false }, hf.deps)),
    ).toContain("No draft with that draftId");
    expect(
      errorText(await juneMakeStatus(stranger, { draftId: id, platform: "x" }, hf.deps)),
    ).toContain("No draft");
    expect(
      errorText(
        await juneMake(ctx, { draftId: id, platform: "instagram", confirm: false }, hf.deps),
      ),
    ).toContain('platform "x"');
    expect(
      errorText(await juneMake(ctx, { draftId: id, platform: "tiktok", confirm: false }, hf.deps)),
    ).toContain("june_make");
    const creator = await makeCreator(db);
    const textId = await insertDraft(db, creator.id, { format: "text", xText: "Just text." });
    expect(
      errorText(
        await juneMake(
          makeCtx(db, creator),
          { draftId: textId, platform: "x", confirm: false },
          hf.deps,
        ),
      ),
    ).toContain("nothing for Higgsfield to make");
    expect(hf.calls).toHaveLength(0);
  });
});
