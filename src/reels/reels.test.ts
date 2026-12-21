import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { type ConnectedToolResult, NotConnectedError } from "@/connect";
import { CardMeta, type DraftInput, ReelPlan } from "@/core/contracts";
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
import type { ToolResult } from "@/mcp/ctx";
import { juneRemember } from "@/mcp/tools/remember";
import { juneShow } from "@/mcp/tools/show";
import {
  generateArgs,
  HIGGSFIELD,
  normalizeStatus,
  parseJob,
  reelClips,
  reelPrompt,
  shapeOf,
} from "./higgsfield";
import { reelHasAiVideo } from "./schemas";
import { juneMakeReel, juneReelStatus, type ReelDeps } from "./tools";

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
    expect(generateArgs(clip as never, true)).toMatchObject({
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

afterAll(async () => {
  if (!hasDb) return;
  await cleanupCreators(testDb());
  await closeDb();
});

describe.skipIf(!hasDb)("june_show + june_remember with a Reel", () => {
  const db = testDb();

  it("stores the reel and returns it (and a saved video) in the card meta", async () => {
    const creator = await makeCreator(db);
    const ctx = makeCtx(db, creator);
    const first = await juneShow(ctx, { drafts: [{ ...DRAFT, reel: BROLL_PLAN }] });
    if (first.isError) throw new Error("show failed");
    const id = first.structuredContent.draftIds[0] ?? "";
    const [row] = await db.select().from(drafts).where(eq(drafts.id, id));
    expect(row?.reel).toEqual(BROLL_PLAN);

    success(
      await juneRemember(ctx, {
        kind: "reel_video",
        draftId: id,
        videoUrl: "https://cdn.higgsfield.ai/a.mp4",
      }),
    );
    // Shown again (same xText and reel, as june_remember asks): the plan and the video come back.
    const again = await juneShow(ctx, { drafts: [{ ...DRAFT, reel: BROLL_PLAN }] });
    if (again.isError) throw new Error("show failed");
    const meta = CardMeta.parse(again._meta);
    expect(meta.drafts[0]?.reel).toEqual(BROLL_PLAN);
    expect(meta.drafts[0]?.videoUrl).toBe("https://cdn.higgsfield.ai/a.mp4");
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

  async function reelDraft(plan: ReelPlan = BROLL_PLAN) {
    const creator = await makeCreator(db);
    const ctx = makeCtx(db, creator);
    const shown = await juneShow(ctx, {
      drafts: [{ ...DRAFT, xText: `${DRAFT.xText} ${Math.random()}`, reel: plan }],
    });
    if (shown.isError) throw new Error("show failed");
    return { ctx, creator, id: shown.structuredContent.draftIds[0] ?? "" };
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
