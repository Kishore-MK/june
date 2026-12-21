import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  CardMeta,
  ContentFormats,
  type DraftInput,
  type ImagePlan,
  ShowOutput,
  type VideoPlan,
} from "@/core/contracts";
import { creators, drafts, rules } from "@/db/schema";
import {
  cleanupCreators,
  closeDb,
  fakeCard,
  hasDb,
  makeCreator,
  makeCtx,
  TEST_DASHBOARD_URL,
  testDb,
} from "./__fixtures__/harness";
import { RECONNECT, type ToolResult } from "./ctx";
import { idemKey, juneShow } from "./tools/show";

const REEL = {
  hook: "Delete one tool this week",
  caption: "Less is more.\n\nWhat did you remove this week?\n\n#devtools #buildinpublic",
  broll: [
    {
      shot: "A desk with one laptop",
      seconds: 4,
      source: "ai" as const,
      prompt: "Slow push-in on a tidy desk with one laptop, vertical 9:16, soft morning light",
    },
  ],
};

/** A demo video plan that passes every check: opens on a face, beats in order, one 8 s AI shot. */
const DEMO_PLAN: VideoPlan = {
  hook: { say: "I tried to break my own support agent.", onScreen: "Trying to break my agent" },
  seconds: 78,
  beats: [
    { at: 0, say: "I tried to break my own support agent.", show: "Me at my desk", source: "film" },
    { at: 3, say: "Attempt one: the package never arrived.", show: "The chat", source: "screen" },
    {
      at: 18,
      show: "A parcel on a doorstep",
      source: "ai",
      prompt: "A cardboard parcel on a doorstep, slow push-in, soft daylight, stylized",
    },
    { at: 26, say: "Attempt two: I get angry.", show: "The chat again", source: "screen" },
    { at: 70, show: "End card", source: "graphic", onScreen: "Knows when to say no" },
  ],
  ending: "A good agent knows when to say no.",
};

const IDEA = { trend: "ai agents", why: "Launch videos win on X right now", score: 8 };

const DEMO: DraftInput = {
  ...IDEA,
  format: "demo_video",
  xText: "I tried to break my own support agent. It held.",
  video: DEMO_PLAN,
};

const CAROUSEL_PLAN: ImagePlan = {
  takeaway: "Agents fail at the handoff, not the model",
  slides: [
    {
      headline: "Where agents break",
      visual: "A flow with 4 labelled boxes",
      source: "ai",
      prompt: "A flow diagram: Ask, Plan, Act, Handoff",
    },
    {
      headline: "It's the handoff",
      visual: "The Handoff box in the accent colour",
      source: "ai",
      prompt: "One box labelled Handoff, highlighted",
    },
    { headline: "Send this to your team", visual: "Plain end slide", source: "screenshot" },
  ],
};

const CAROUSEL: DraftInput = {
  ...IDEA,
  format: "carousel",
  xText: "Agents fail at the handoff.",
  igCaption: "Agents fail at the handoff, not the model. Save this for your next build.",
  image: CAROUSEL_PLAN,
};

/** A talking video plan for X and Instagram that passes every check: one 8 s AI shot. */
const TALKING_PLAN: VideoPlan = {
  hook: { say: "40 lines. 10 minutes back every day.", onScreen: "40 lines, 10 minutes a day" },
  seconds: 30,
  beats: [
    { at: 0, say: "40 lines. 10 minutes back every day.", show: "Me to camera", source: "film" },
    { at: 4, say: "Here's the whole CLI.", show: "The CLI in my terminal", source: "screen" },
    {
      at: 12,
      show: "A desk clock spinning backwards",
      source: "ai",
      prompt: "A desk clock spinning backwards, playful, soft morning light, stylized",
    },
    { at: 20, say: "Tiny tools, big wins.", show: "Me to camera", source: "film" },
  ],
  ending: "What tiny tool saves you time?",
};

/** Three ideas for a creator with both handles: two text posts (X) and a talking video (both). */
const DRAFTS: DraftInput[] = [
  {
    format: "text",
    xText: "Hot take: the best dev tool is the one you delete. What did you remove this week?",
    trend: "dev tools",
    why: "Rides the dev tools trend and invites replies",
    score: 8,
  },
  {
    format: "talking_video",
    xText: "I shipped a tiny CLI today. 40 lines, saves me 10 minutes a day.",
    igCaption: "Tiny tools, big wins.\n\n#indiehacker",
    video: TALKING_PLAN,
    trend: "evergreen",
    why: "Personal story with a concrete number",
    score: 7,
  },
  {
    format: "text",
    xText: "What's one tool you'd never give up?",
    trend: "evergreen",
    why: "Easy to answer, invites replies",
    score: 6,
  },
];

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function success<T>(r: ToolResult<T>) {
  if (r.isError) throw new Error(`expected success, got: ${r.content[0]?.text}`);
  return r;
}

function errorText<T>(r: ToolResult<T>): string {
  if (!r.isError) throw new Error("expected an error result");
  return r.content[0]?.text ?? "";
}

describe("idemKey", () => {
  it("depends on the creator and both texts only", () => {
    const d = { xText: "post", igCaption: "caption" };
    expect(idemKey("a", d)).toBe(idemKey("a", { ...d }));
    expect(idemKey("a", d)).not.toBe(idemKey("b", d));
    expect(idemKey("a", d)).not.toBe(idemKey("a", { ...d, igCaption: "other" }));
    expect(idemKey("a", d)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("keeps the old idem key for legacy drafts", () => {
    expect(idemKey("c", { xText: "a", igCaption: "" })).toBe(sha256("c\na\n"));
    // A format (or a plan) makes it a different idea: the same text in two formats is two rows.
    const withFormat = idemKey("c", { xText: "a", igCaption: "", format: "text" });
    expect(withFormat).toBe(sha256("c\na\n\ntext\nnull"));
    const video = { video: DEMO_PLAN };
    expect(idemKey("c", { xText: "a", igCaption: "", format: "demo_video", plan: video })).toBe(
      sha256(`c\na\n\ndemo_video\n${JSON.stringify(video)}`),
    );
  });
});

describe.skipIf(!hasDb)("june_show", () => {
  const db = testDb();
  afterAll(async () => {
    await cleanupCreators(db);
    await closeDb();
  });

  it("stores drafts and returns the card in _meta", async () => {
    const creator = await makeCreator(db);
    const card = fakeCard();
    const res = success(await juneShow(makeCtx(db, creator, { card }), { drafts: DRAFTS }));
    const out = ShowOutput.parse(res.structuredContent);
    expect(out.draftIds).toHaveLength(3);
    expect(out.usedCustomLayout).toBe(false);
    expect(out.layoutErrors).toEqual([]);

    const meta = CardMeta.parse(res._meta);
    expect(meta.openui).toBe("root = Stack([]) // 3");
    expect(meta.drafts.map((d) => d.id)).toEqual(out.draftIds);
    expect(meta.drafts.every((d) => d.status === "shown")).toBe(true);
    expect(meta.creator).toEqual({ x: "demo_x", instagram: "demo_ig" });
    expect(meta.dashboardUrl).toBe(TEST_DASHBOARD_URL);
    expect(card.draftsToOpenUI).toHaveBeenCalledOnce();
    expect(card.draftsToOpenUI.mock.calls[0]?.[0]).not.toHaveProperty("openui");

    expect(res.content).toHaveLength(1);
    expect(res.content[0]?.text).not.toContain("\n");
    expect(res.content[0]?.text).toContain("Showing 3 drafts");
    // The model-facing result stays tiny; the drafts travel in _meta.
    expect(JSON.stringify(res.structuredContent).length).toBeLessThan(400);

    const rows = await db.select().from(drafts).where(eq(drafts.creatorId, creator.id));
    expect(rows).toHaveLength(3);
  });

  it("is idempotent: the same drafts shown again (even concurrently) are one row each", async () => {
    const creator = await makeCreator(db);
    const ctx = makeCtx(db, creator);
    const first = success(await juneShow(ctx, { drafts: DRAFTS }));
    const [again, concurrent] = await Promise.all([
      juneShow(ctx, { drafts: DRAFTS }),
      juneShow(ctx, { drafts: [...DRAFTS].reverse() }),
    ]);
    expect(success(again).structuredContent.draftIds).toEqual(first.structuredContent.draftIds);
    expect(success(concurrent).structuredContent.draftIds).toEqual(
      [...first.structuredContent.draftIds].reverse(),
    );
    const dup = success(await juneShow(ctx, { drafts: [DRAFTS[0], DRAFTS[0]] }));
    expect(dup.structuredContent.draftIds).toEqual([first.structuredContent.draftIds[0]]);

    const rows = await db.select().from(drafts).where(eq(drafts.creatorId, creator.id));
    expect(rows).toHaveLength(3);
  });

  it("keeps creators apart: the same text for another creator is a new draft", async () => {
    const a = await makeCreator(db);
    const b = await makeCreator(db);
    const ra = success(await juneShow(makeCtx(db, a), { drafts: [DRAFTS[0]] }));
    const rb = success(await juneShow(makeCtx(db, b), { drafts: [DRAFTS[0]] }));
    expect(ra.structuredContent.draftIds[0]).not.toBe(rb.structuredContent.draftIds[0]);
  });

  it("links the dashboard only when its URL is a valid http(s) URL", async () => {
    const creator = await makeCreator(db);
    for (const bad of ["", "not a url", "javascript:alert(1)"]) {
      const res = success(
        await juneShow(makeCtx(db, creator, { dashboardUrl: () => bad }), { drafts: DRAFTS }),
      );
      expect(CardMeta.parse(res._meta), bad).not.toHaveProperty("dashboardUrl");
    }
    const local = success(
      await juneShow(
        makeCtx(db, creator, { dashboardUrl: () => "http://127.0.0.1:3000/dashboard" }),
        {
          drafts: DRAFTS,
        },
      ),
    );
    expect(CardMeta.parse(local._meta).dashboardUrl).toBe("http://127.0.0.1:3000/dashboard");
  });

  it("uses a valid custom layout", async () => {
    const creator = await makeCreator(db);
    const layout = 'root = Stack([CardHeader("Week plan", "3 ideas")])';
    const res = success(await juneShow(makeCtx(db, creator), { drafts: DRAFTS, layout }));
    expect(res.structuredContent.usedCustomLayout).toBe(true);
    expect(CardMeta.parse(res._meta).openui).toBe(layout);
  });

  it("falls back to the default card and returns layout errors", async () => {
    const creator = await makeCreator(db);
    const card = fakeCard();
    const res = success(
      await juneShow(makeCtx(db, creator, { card }), { drafts: DRAFTS, layout: "nonsense(" }),
    );
    expect(res.structuredContent.usedCustomLayout).toBe(false);
    expect(res.structuredContent.layoutErrors).toEqual(["line 1: expected root = …"]);
    expect(CardMeta.parse(res._meta).openui).toBe("root = Stack([]) // 3");
    expect(res.content[0]?.text).toContain("june_ui_guide");
  });

  it("falls back when the layout check itself fails", async () => {
    const creator = await makeCreator(db);
    const card = fakeCard({
      validateOpenUI: () => {
        throw new Error("boom");
      },
    });
    const res = success(
      await juneShow(makeCtx(db, creator, { card }), { drafts: DRAFTS, layout: "root = x" }),
    );
    expect(res.structuredContent.usedCustomLayout).toBe(false);
    expect(res.structuredContent.layoutErrors).toHaveLength(1);
  });

  it("says how to recover when the card cannot be built", async () => {
    const creator = await makeCreator(db);
    const card = fakeCard({
      draftsToOpenUI: () => {
        throw new Error("not implemented");
      },
    });
    const text = errorText(await juneShow(makeCtx(db, creator, { card }), { drafts: DRAFTS }));
    expect(text).toContain("plain text");
  });

  it("passes a rule proposal to the card unless the creator already decided it", async () => {
    const creator = await makeCreator(db);
    const ctx = makeCtx(db, creator);
    const ruleProposal = { observationKey: "x:ends_with_question", text: "End with a question." };
    const fresh = success(await juneShow(ctx, { drafts: DRAFTS, ruleProposal }));
    expect(CardMeta.parse(fresh._meta).ruleProposal).toEqual(ruleProposal);

    await db.insert(rules).values({
      creatorId: creator.id,
      text: "End with a question.",
      status: "rejected",
      observationKey: "x:ends_with_question",
    });
    const decided = success(await juneShow(ctx, { drafts: DRAFTS, ruleProposal }));
    expect(CardMeta.parse(decided._meta).ruleProposal).toBeUndefined();
    expect(decided.content[0]?.text).toContain("already decided");
  });

  it("rejects invalid drafts with a fixable message", async () => {
    const creator = await makeCreator(db);
    const tooLong = { ...DRAFTS[0], xText: "a".repeat(281) };
    const text = errorText(await juneShow(makeCtx(db, creator), { drafts: [tooLong] }));
    expect(text).toContain("drafts.0.xText");
    expect(text).toContain("≤ 280");
    expect(errorText(await juneShow(makeCtx(db, creator), { drafts: [] }))).toContain("1–3 drafts");
  });

  it("stores an X-only idea for a creator without Instagram, and an Instagram-only video without X", async () => {
    const xOnly = await makeCreator(db, { igHandle: null });
    const one = { trend: "evergreen", why: "Short and plain", score: 6 };
    const res = success(
      await juneShow(makeCtx(db, xOnly), { drafts: [{ ...one, format: "text", xText: "On X" }] }),
    );
    const [x] = CardMeta.parse(res._meta).drafts;
    expect(x?.format).toBe("text");
    expect(x?.xText).toBe("On X");
    expect(x?.igCaption).toBeUndefined();
    expect(x?.video).toBeUndefined();
    expect(x?.reel).toBeUndefined();

    const igOnly = await makeCreator(db, { xHandle: null });
    const caption = "Tiny tools, big wins.\n\n#indiehacker";
    const res2 = success(
      await juneShow(makeCtx(db, igOnly), {
        drafts: [{ ...one, format: "talking_video", igCaption: caption, video: TALKING_PLAN }],
      }),
    );
    const [ig] = CardMeta.parse(res2._meta).drafts;
    expect(ig?.xText).toBeUndefined();
    expect(ig?.format).toBe("talking_video");
    expect(ig?.video?.hook).toEqual(TALKING_PLAN.hook);
    // Frames only for the platform the idea is for.
    expect(Object.keys(ig?.video?.frames ?? {})).toEqual(["instagram"]);
    expect(ig?.igCaption).toBe(caption);
    expect(ig?.reel).toBeUndefined();
  });

  it("refuses ideas for a platform the creator has no handle for, and stores nothing", async () => {
    const both = DRAFTS[1];
    const xOnly = await makeCreator(db, { igHandle: null });
    const noIg = errorText(await juneShow(makeCtx(db, xOnly), { drafts: [both] }));
    expect(noIg).toContain("drafts.0");
    expect(noIg).toContain("no Instagram handle");
    const igOnly = await makeCreator(db, { xHandle: null });
    const noX = errorText(await juneShow(makeCtx(db, igOnly), { drafts: [both] }));
    expect(noX).toContain("no X handle");
    for (const c of [xOnly, igOnly]) {
      expect(await db.select().from(drafts).where(eq(drafts.creatorId, c.id))).toHaveLength(0);
    }
  });

  it("refuses texts without a format (text is never the fallback), and an idea for no platform", async () => {
    const creator = await makeCreator(db);
    const captionOnly = { xText: "Hi", igCaption: "cap", trend: "t", why: "w", score: 5 };
    const text = errorText(await juneShow(makeCtx(db, creator), { drafts: [captionOnly] }));
    expect(text).toContain("drafts.0");
    expect(text).toContain("add format");
    expect(text).toContain("text only when the creator asked");
    expect(await db.select().from(drafts).where(eq(drafts.creatorId, creator.id))).toHaveLength(0);
    const none = errorText(
      await juneShow(makeCtx(db, creator), {
        drafts: [{ format: "talking_video", video: DEMO_PLAN, ...IDEA }],
      }),
    );
    expect(none).toContain("xText");
    expect(none).toContain("igCaption");
  });

  // ---------- Formats and plans (plans/13, plans/14 Task 1) ----------

  async function rowsOf(creatorId: string) {
    return db.select().from(drafts).where(eq(drafts.creatorId, creatorId));
  }

  async function contentFormatsOf(creatorId: string) {
    const [row] = await db
      .select({ cf: creators.contentFormats })
      .from(creators)
      .where(eq(creators.id, creatorId));
    return ContentFormats.parse(row?.cf ?? {});
  }

  function withPlan(over: Partial<VideoPlan>): DraftInput {
    return { ...DEMO, video: { ...DEMO_PLAN, ...over } };
  }

  it("X-only creator: a demo_video with a video plan is stored and shown", async () => {
    const xOnly = await makeCreator(db, { igHandle: null });
    const ctx = makeCtx(db, xOnly);
    const res = success(await juneShow(ctx, { drafts: [DEMO] }));
    expect(res.structuredContent.draftIds).toHaveLength(1);
    expect(res.structuredContent.notes).toBeUndefined();

    const [row] = await rowsOf(xOnly.id);
    expect(row?.format).toBe("demo_video");
    expect(row?.igCaption).toBe("");
    const plan = row?.plan as { video: VideoPlan };
    expect(plan.video.frames?.x).toEqual({ aspect: "16:9", resolution: "720p" });
    // Frames are filled only for the platforms the idea is for.
    expect(plan.video.frames?.instagram).toBeUndefined();
    expect(plan.video.beats).toEqual(DEMO_PLAN.beats);

    const [shown] = CardMeta.parse(res._meta).drafts;
    expect(shown?.format).toBe("demo_video");
    expect(shown?.video?.hook).toEqual(DEMO_PLAN.hook);
    expect(shown?.video?.frames?.x).toEqual({ aspect: "16:9", resolution: "720p" });
    expect(shown?.xText).toBe(DEMO.xText);
    expect(shown?.reel).toBeUndefined();

    // Shown again: the same row.
    const again = success(await juneShow(ctx, { drafts: [DEMO] }));
    expect(again.structuredContent.draftIds).toEqual(res.structuredContent.draftIds);
    expect(await rowsOf(xOnly.id)).toHaveLength(1);
  });

  it("refuses a new idea without format", async () => {
    const creator = await makeCreator(db);
    const { format: _, ...noFormat } = DEMO;
    const text = errorText(await juneShow(makeCtx(db, creator), { drafts: [noFormat] }));
    expect(text).toContain("drafts.0");
    expect(text).toContain("add format");
    expect(await rowsOf(creator.id)).toHaveLength(0);
  });

  it("refuses text with igCaption", async () => {
    const creator = await makeCreator(db);
    const draft = { ...IDEA, format: "text", xText: "Short take", igCaption: "cap" };
    const text = errorText(await juneShow(makeCtx(db, creator), { drafts: [draft] }));
    expect(text).toContain("text is X only");
  });

  it("refuses a video format without video", async () => {
    const creator = await makeCreator(db);
    const draft = { ...IDEA, format: "talking_video", xText: "Watch this" };
    const text = errorText(await juneShow(makeCtx(db, creator), { drafts: [draft] }));
    expect(text).toContain("drafts.0");
    expect(text).toContain("needs video");
  });

  it("refuses a diagram without image", async () => {
    const creator = await makeCreator(db);
    const draft = { ...IDEA, format: "diagram", xText: "How it works", video: DEMO_PLAN };
    const text = errorText(await juneShow(makeCtx(db, creator), { drafts: [draft] }));
    expect(text).toContain("needs image");
  });

  it("refuses a first beat that is a graphic", async () => {
    const creator = await makeCreator(db);
    const beats = DEMO_PLAN.beats.map((b, i) =>
      i === 0 ? { at: 0, show: "Title card", source: "graphic" as const } : b,
    );
    const text = errorText(await juneShow(makeCtx(db, creator), { drafts: [withPlan({ beats })] }));
    expect(text).toContain("open on a face or the product");
  });

  it("refuses beats out of time order", async () => {
    const creator = await makeCreator(db);
    // 0, 26, 18, 3, 70: the second and fourth beats swapped.
    const beats = DEMO_PLAN.beats.map((b, i) => ({ ...b, at: [0, 26, 18, 3, 70][i] ?? b.at }));
    const text = errorText(await juneShow(makeCtx(db, creator), { drafts: [withPlan({ beats })] }));
    expect(text).toContain("time order");
  });

  it("refuses an AI shot outside 4–15 s", async () => {
    const creator = await makeCreator(db);
    // The AI beat at 18 s now runs until 40 s: 22 s, longer than one AI clip.
    const beats = DEMO_PLAN.beats.map((b, i) => (i === 3 ? { ...b, at: 40 } : b));
    const text = errorText(await juneShow(makeCtx(db, creator), { drafts: [withPlan({ beats })] }));
    expect(text).toContain("4–15 s");
  });

  it("refuses a 141 s demo for X, and accepts 170 s for Instagram only", async () => {
    const creator = await makeCreator(db);
    const text = errorText(
      await juneShow(makeCtx(db, creator), { drafts: [withPlan({ seconds: 141 })] }),
    );
    expect(text).toContain("140");

    const igOnly = await makeCreator(db, { xHandle: null });
    const { xText: _, ...noX } = withPlan({ seconds: 170 });
    const res = success(
      await juneShow(makeCtx(db, igOnly), {
        drafts: [{ ...noX, igCaption: "I tried to break my own agent." }],
      }),
    );
    expect(res.structuredContent.draftIds).toHaveLength(1);
    const [row] = await rowsOf(igOnly.id);
    expect((row?.plan as { video: VideoPlan } | undefined)?.video.frames).toEqual({
      instagram: { aspect: "9:16", resolution: "720p" },
    });
  });

  it("refuses an Instagram carousel at 16:9", async () => {
    const creator = await makeCreator(db);
    const draft = {
      ...CAROUSEL,
      image: { ...CAROUSEL_PLAN, frames: { instagram: { aspect: "16:9", resolution: "2k" } } },
    };
    const text = errorText(await juneShow(makeCtx(db, creator), { drafts: [draft] }));
    expect(text).toContain("1:1, 4:5 or 3:4");
  });

  it("refuses a carousel with 2 slides and a diagram with 5", async () => {
    const creator = await makeCreator(db);
    const two = {
      ...CAROUSEL,
      image: { ...CAROUSEL_PLAN, slides: CAROUSEL_PLAN.slides.slice(0, 2) },
    };
    expect(errorText(await juneShow(makeCtx(db, creator), { drafts: [two] }))).toContain("3–10");
    const slide = CAROUSEL_PLAN.slides[0] as ImagePlan["slides"][number];
    const five = {
      ...CAROUSEL,
      format: "diagram",
      image: { ...CAROUSEL_PLAN, slides: [slide, slide, slide, slide, slide] },
    };
    expect(errorText(await juneShow(makeCtx(db, creator), { drafts: [five] }))).toContain("1–4");
  });

  it("stores a carousel for both platforms with each platform's frame", async () => {
    const creator = await makeCreator(db);
    const res = success(await juneShow(makeCtx(db, creator), { drafts: [CAROUSEL] }));
    expect(res.structuredContent.draftIds).toHaveLength(1);
    const [row] = await rowsOf(creator.id);
    expect(row?.format).toBe("carousel");
    expect(row?.igCaption).toBe(CAROUSEL.igCaption);
    expect((row?.plan as { image: ImagePlan } | undefined)?.image.frames).toEqual({
      x: { aspect: "4:5", resolution: "2k" },
      instagram: { aspect: "4:5", resolution: "2k" },
    });
    const [shown] = CardMeta.parse(res._meta).drafts;
    expect(shown?.image?.takeaway).toBe(CAROUSEL_PLAN.takeaway);
    expect(shown?.format).toBe("carousel");
  });

  it("uses the creator's saved frame, and a frame Claude passes over both", async () => {
    const creator = await makeCreator(db);
    await db
      .update(creators)
      .set({
        contentFormats: {
          frames: { demo_video: { x: { aspect: "9:16", resolution: "1080p" } } },
        },
      })
      .where(eq(creators.id, creator.id));
    success(await juneShow(makeCtx(db, creator), { drafts: [DEMO] }));
    const asked = withPlan({ frames: { x: { aspect: "1:1", resolution: "720p" } } });
    success(await juneShow(makeCtx(db, creator), { drafts: [{ ...asked, xText: "Other" }] }));
    const rows = await rowsOf(creator.id);
    const frames = rows.map((r) => (r.plan as { video: VideoPlan }).video.frames?.x);
    expect(frames).toContainEqual({ aspect: "9:16", resolution: "1080p" });
    expect(frames).toContainEqual({ aspect: "1:1", resolution: "720p" });
  });

  it("requires a research reference when the last research returned urls", async () => {
    const creator = await makeCreator(db);
    const url = "https://youtube.com/watch?v=a";
    await db
      .update(creators)
      .set({ lastResearch: { at: new Date().toISOString(), urls: [url] } })
      .where(eq(creators.id, creator.id));
    const ctx = makeCtx(db, creator);
    const none = errorText(await juneShow(ctx, { drafts: [DEMO] }));
    expect(none).toContain("june_research");
    const other = withPlan({
      references: [{ title: "Another video", url: "https://youtube.com/watch?v=b", why: "w" }],
    });
    expect(errorText(await juneShow(ctx, { drafts: [other] }))).toContain("june_research");
    expect(await rowsOf(creator.id)).toHaveLength(0);

    const cited = withPlan({ references: [{ title: "Kettle returns", url, why: "Same hook" }] });
    success(await juneShow(ctx, { drafts: [cited] }));
    // The same video with a www. host still counts.
    const loose = withPlan({
      references: [{ title: "Kettle", url: "https://www.youtube.com/watch?v=a", why: "w" }],
    });
    success(await juneShow(ctx, { drafts: [{ ...loose, xText: "Loose link" }] }));
  });

  it("references are optional when last research is null, empty, or older than 24 h", async () => {
    const fresh = await makeCreator(db);
    success(await juneShow(makeCtx(db, fresh), { drafts: [DEMO] }));

    const empty = await makeCreator(db);
    await db
      .update(creators)
      .set({ lastResearch: { at: new Date().toISOString(), urls: [] } })
      .where(eq(creators.id, empty.id));
    success(await juneShow(makeCtx(db, empty), { drafts: [DEMO] }));

    const old = await makeCreator(db);
    const dayAgo = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    await db
      .update(creators)
      .set({ lastResearch: { at: dayAgo, urls: ["https://youtube.com/watch?v=a"] } })
      .where(eq(creators.id, old.id));
    success(await juneShow(makeCtx(db, old), { drafts: [DEMO] }));
  });

  it("notes a 16:9 video for Instagram", async () => {
    const creator = await makeCreator(db);
    const draft = {
      ...withPlan({ frames: { instagram: { aspect: "16:9", resolution: "720p" } } }),
      igCaption: "I tried to break my own support agent.",
    };
    const res = success(await juneShow(makeCtx(db, creator), { drafts: [draft] }));
    const out = ShowOutput.parse(res.structuredContent);
    expect(out.notes).toHaveLength(1);
    expect(out.notes?.[0]).toContain("drafts.0");
    expect(out.notes?.[0]).toContain("letterboxed");
    expect(res.content[0]?.text).toContain("letterboxed");
  });

  it("refuses the older shapes from Claude (a reel, or xText alone) and stores nothing", async () => {
    const igOnly = await makeCreator(db, { xHandle: null });
    const reel = errorText(
      await juneShow(makeCtx(db, igOnly), { drafts: [{ ...IDEA, reel: REEL }] }),
    );
    expect(reel).toContain("drafts.0");
    expect(reel).toContain("reel is for older drafts");
    expect(reel).toContain("talking_video");
    // A reel next to a format is refused too: the plan goes in video, the caption in igCaption.
    const talking = {
      ...IDEA,
      format: "talking_video",
      igCaption: REEL.caption,
      video: TALKING_PLAN,
      reel: REEL,
    };
    const both = errorText(await juneShow(makeCtx(db, igOnly), { drafts: [talking] }));
    expect(both).toContain("reel is for older drafts");
    expect(await rowsOf(igOnly.id)).toHaveLength(0);

    const xOnly = await makeCreator(db, { igHandle: null });
    const plain = errorText(
      await juneShow(makeCtx(db, xOnly), { drafts: [{ ...IDEA, xText: "Plain take" }] }),
    );
    expect(plain).toContain("drafts.0");
    expect(plain).toContain("add format");
    expect(await rowsOf(xOnly.id)).toHaveLength(0);
    // The same text with format text is stored.
    const text = success(
      await juneShow(makeCtx(db, xOnly), {
        drafts: [{ ...IDEA, format: "text", xText: "Plain take" }],
      }),
    );
    expect(CardMeta.parse(text._meta).drafts[0]?.format).toBe("text");
  });

  it("records a pick when none in the last 6 hours, not again in the same sitting", async () => {
    const creator = await makeCreator(db);
    const ctx = makeCtx(db, creator);
    const first = success(await juneShow(ctx, { drafts: [DEMO] }));
    let cf = await contentFormatsOf(creator.id);
    expect(cf.picks.map((p) => p.format)).toEqual(["demo_video"]);
    expect(CardMeta.parse(first._meta).format).toMatchObject({ ask: false, current: "demo_video" });

    success(await juneShow(ctx, { drafts: [CAROUSEL] }));
    cf = await contentFormatsOf(creator.id);
    expect(cf.picks).toHaveLength(1);

    // A pick from 7 hours ago is another sitting: this one counts.
    const old = new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString();
    const other = await makeCreator(db);
    await db
      .update(creators)
      .set({ contentFormats: { picks: [{ format: "diagram", at: old }], pickCount: 1 } })
      .where(eq(creators.id, other.id));
    success(await juneShow(makeCtx(db, other), { drafts: [CAROUSEL] }));
    cf = await contentFormatsOf(other.id);
    expect(cf.picks.map((p) => p.format)).toEqual(["diagram", "carousel"]);
    expect(cf.pickCount).toBe(2);

    // A draft without format is refused, so it is not a pick.
    const legacy = await makeCreator(db);
    const refused = await juneShow(makeCtx(db, legacy), {
      drafts: [{ ...IDEA, xText: "Plain take" }],
    });
    expect(errorText(refused)).toContain("add format");
    expect((await contentFormatsOf(legacy.id)).picks).toHaveLength(0);
  });

  it("ask shows the picker", async () => {
    const creator = await makeCreator(db);
    const card = fakeCard();
    const ask = { suggested: "podcast_clip", why: "Your interview clip is trending" };
    const res = success(await juneShow(makeCtx(db, creator, { card }), { ask }));
    expect(res.structuredContent.draftIds).toEqual([]);
    const meta = CardMeta.parse(res._meta);
    expect(meta.ask).toEqual(ask);
    expect(meta.format?.ask).toBe(true);
    expect(meta.drafts).toEqual([]);
    expect(card.draftsToOpenUI.mock.calls[0]?.[0]).toMatchObject({ ask });
    expect(res.content[0]?.text).toContain("picker");
    expect(await rowsOf(creator.id)).toHaveLength(0);
    expect((await contentFormatsOf(creator.id)).picks).toHaveLength(0);
  });

  it("ask refuses text for a creator without X, and ask with drafts", async () => {
    const igOnly = await makeCreator(db, { xHandle: null });
    const ask = { suggested: "text", why: "Short and quick" };
    const text = errorText(await juneShow(makeCtx(db, igOnly), { ask }));
    expect(text).toContain("ask.suggested");
    expect(text).toContain("X only");

    const creator = await makeCreator(db);
    const both = errorText(
      await juneShow(makeCtx(db, creator), {
        ask: { suggested: "demo_video", why: "w" },
        drafts: [DEMO],
      }),
    );
    expect(both).toContain("not both");
  });

  it("tells the model to reconnect for an unknown creator", async () => {
    const creator = await makeCreator(db);
    const ghost = { ...creator, id: "00000000-0000-4000-8000-000000000000" };
    expect(errorText(await juneShow(makeCtx(db, ghost), { drafts: DRAFTS }))).toBe(RECONNECT);
  });
});
