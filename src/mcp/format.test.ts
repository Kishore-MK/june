/**
 * june_format (card-only): picks, the default offer, "Not yet", and frame changes that update the
 * saved frame and the creator's own draft together (plans/13, plans/14 Task 2).
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { ContentFormats, FormatState, type VideoPlan } from "@/core/contracts";
import { creators, drafts } from "@/db/schema";
import {
  cleanupCreators,
  closeDb,
  hasDb,
  makeCreator,
  makeCtx,
  testDb,
} from "./__fixtures__/harness";
import type { ToolCtx, ToolResult } from "./ctx";
import { juneFormat } from "./tools/format";

function success<T>(r: ToolResult<T>): T {
  if (r.isError) throw new Error(`expected success, got: ${r.content[0]?.text}`);
  return r.structuredContent;
}

function errorText<T>(r: ToolResult<T>): string {
  if (!r.isError) throw new Error("expected an error result");
  return r.content[0]?.text ?? "";
}

const PLAN: VideoPlan = {
  hook: { say: "I tried to break my own support agent.", onScreen: "Trying to break my agent" },
  frames: {
    x: { aspect: "16:9", resolution: "720p" },
    instagram: { aspect: "9:16", resolution: "720p" },
  },
  seconds: 78,
  beats: [
    {
      at: 0,
      say: "Attempt one: the package never arrived.",
      show: "screen: chat",
      source: "screen",
    },
    {
      at: 18,
      show: "a parcel on a doorstep, slow push-in",
      source: "ai",
      prompt: "parcel, push-in",
    },
  ],
  ending: "A good agent knows when to say no.",
};

describe.skipIf(!hasDb)("june_format", () => {
  const db = testDb();
  afterAll(async () => {
    await cleanupCreators(db);
    await closeDb();
  });

  let clock = new Date("2026-12-22T10:00:00.000Z").getTime();
  /** A ctx whose clock moves one minute per call, like taps a little apart. */
  async function setup(handles?: { xHandle?: string | null; igHandle?: string | null }) {
    const creator = await makeCreator(db, handles);
    const ctx = makeCtx(db, creator, {
      now: () => {
        clock += 60_000;
        return new Date(clock);
      },
    });
    return { creator, ctx };
  }

  async function stored(creatorId: string): Promise<ContentFormats> {
    const [row] = await db
      .select({ cf: creators.contentFormats })
      .from(creators)
      .where(eq(creators.id, creatorId));
    return ContentFormats.parse(row?.cf ?? {});
  }

  async function insertDraft(
    creatorId: string,
    over: Partial<typeof drafts.$inferInsert> = {},
  ): Promise<string> {
    const [row] = await db
      .insert(drafts)
      .values({
        creatorId,
        xText: "I tried to break my own support agent. Here is what happened.",
        igCaption: "I tried to break my own support agent.",
        format: "demo_video",
        plan: { video: PLAN },
        trend: "evergreen",
        why: "Shows the product doing one job",
        score: 8,
        status: "shown",
        idemKey: randomUUID(),
        ...over,
      })
      .returning({ id: drafts.id });
    if (!row) throw new Error("draft insert failed");
    return row.id;
  }

  async function planOf(draftId: string) {
    const [row] = await db.select({ plan: drafts.plan }).from(drafts).where(eq(drafts.id, draftId));
    return row?.plan as { video?: VideoPlan } | null;
  }

  it("records a pick", async () => {
    const { creator, ctx } = await setup();
    const res = await juneFormat(ctx, { pick: "diagram" });
    const state = success(res);
    expect(() => FormatState.parse(state)).not.toThrow();
    expect(state).toMatchObject({
      ask: false,
      current: "diagram",
      default: null,
      picks: ["diagram"],
      offerDefault: false,
    });
    const cf = await stored(creator.id);
    expect(cf.picks.map((p) => p.format)).toEqual(["diagram"]);
    expect(cf.pickCount).toBe(1);
    if (res.isError) return;
    expect(res.content[0]?.text).toContain("Diagram");
  });

  it("offerDefault after the same format twice", async () => {
    const { ctx } = await setup();
    expect(success(await juneFormat(ctx, { pick: "demo_video" })).offerDefault).toBe(false);
    expect(success(await juneFormat(ctx, { pick: "demo_video" })).offerDefault).toBe(true);
    // A different format breaks the streak.
    expect(success(await juneFormat(ctx, { pick: "carousel" })).offerDefault).toBe(false);
  });

  it('makeDefault saves the pick; refuses text with a message containing "can\'t be the default"', async () => {
    const { creator, ctx } = await setup();
    success(await juneFormat(ctx, { pick: "demo_video" }));
    success(await juneFormat(ctx, { pick: "demo_video" }));
    // The card's "Yes" after a tap: the same pick is not counted twice.
    const state = success(await juneFormat(ctx, { makeDefault: true, pick: "demo_video" }));
    expect(state).toMatchObject({ default: "demo_video", ask: false, offerDefault: false });
    let cf = await stored(creator.id);
    expect(cf.default).toBe("demo_video");
    expect(cf.pickCount).toBe(2);

    // makeDefault alone uses the last pick.
    const other = await setup();
    success(await juneFormat(other.ctx, { pick: "carousel" }));
    expect(success(await juneFormat(other.ctx, { makeDefault: true })).default).toBe("carousel");

    const text = await setup();
    const refused = errorText(await juneFormat(text.ctx, { makeDefault: true, pick: "text" }));
    expect(refused).toContain("can't be the default");
    success(await juneFormat(text.ctx, { pick: "text" }));
    expect(errorText(await juneFormat(text.ctx, { makeDefault: true }))).toContain(
      "can't be the default",
    );
    // Nothing was saved by the refused calls: only the one text pick.
    cf = await stored(text.creator.id);
    expect(cf.default).toBeNull();
    expect(cf.picks.map((p) => p.format)).toEqual(["text"]);

    const none = await setup();
    expect(errorText(await juneFormat(none.ctx, { makeDefault: true }))).toContain("pick");

    // clearDefault goes back to asking each time.
    const cleared = success(await juneFormat(ctx, { clearDefault: true }));
    expect(cleared.default).toBeNull();
    expect((await stored(creator.id)).default).toBeNull();
  });

  it("snooze then two matching picks offers again", async () => {
    const { creator, ctx } = await setup();
    success(await juneFormat(ctx, { pick: "podcast_clip" }));
    expect(success(await juneFormat(ctx, { pick: "podcast_clip" })).offerDefault).toBe(true);
    const snoozed = success(await juneFormat(ctx, { snooze: true }));
    expect(snoozed.offerDefault).toBe(false);
    expect((await stored(creator.id)).snoozedAt).toBe(2);
    expect(success(await juneFormat(ctx, { pick: "podcast_clip" })).offerDefault).toBe(false);
    expect(success(await juneFormat(ctx, { pick: "podcast_clip" })).offerDefault).toBe(true);
  });

  it("a frame change drops what was made for that platform in the old frame, so Make remakes it", async () => {
    const { creator, ctx } = await setup();
    const media = [
      { kind: "video", url: "https://cdn.example/x.mp4", platform: "x", index: 2 },
      { kind: "video", url: "https://cdn.example/ig.mp4", platform: "instagram", index: 2 },
    ];
    const draftId = await insertDraft(creator.id, { media });
    success(
      await juneFormat(ctx, {
        frame: { format: "demo_video", platform: "x", aspect: "1:1", resolution: "720p" },
        draftId,
      }),
    );
    const [row] = await db
      .select({ media: drafts.media })
      .from(drafts)
      .where(eq(drafts.id, draftId));
    expect(row?.media).toEqual([media[1]]);
  });

  it("frame saves for the format and updates that draft's plan frames", async () => {
    const { creator, ctx } = await setup();
    const draftId = await insertDraft(creator.id);
    const state = success(
      await juneFormat(ctx, {
        frame: { format: "demo_video", platform: "x", aspect: "9:16", resolution: "1080p" },
        draftId,
      }),
    );
    expect(state.frames).toEqual({ demo_video: { x: { aspect: "9:16", resolution: "1080p" } } });
    expect((await stored(creator.id)).frames).toEqual(state.frames);
    const plan = await planOf(draftId);
    expect(plan?.video?.frames).toEqual({
      x: { aspect: "9:16", resolution: "1080p" },
      instagram: { aspect: "9:16", resolution: "720p" },
    });
    // The rest of the plan is untouched.
    expect(plan?.video).toEqual({
      ...PLAN,
      frames: { ...PLAN.frames, x: { aspect: "9:16", resolution: "1080p" } },
    });

    // Without draftId it only saves the creator's frame for that content type.
    const saved = success(
      await juneFormat(ctx, {
        frame: { format: "carousel", platform: "instagram", aspect: "3:4", resolution: "4k" },
      }),
    );
    expect(saved.frames.carousel).toEqual({ instagram: { aspect: "3:4", resolution: "4k" } });
    expect(saved.frames.demo_video).toEqual(state.frames.demo_video);
  });

  it("a frame on a draft without frames for that platform adds them", async () => {
    const { creator, ctx } = await setup();
    const { frames: _f, ...noFrames } = PLAN;
    const draftId = await insertDraft(creator.id, { plan: { video: noFrames } });
    success(
      await juneFormat(ctx, {
        frame: { format: "demo_video", platform: "instagram", aspect: "4:5", resolution: "720p" },
        draftId,
      }),
    );
    expect((await planOf(draftId))?.video?.frames).toEqual({
      instagram: { aspect: "4:5", resolution: "720p" },
    });
  });

  it("frame for another creator's draft is refused", async () => {
    const a = await setup();
    const b = await setup();
    const draftId = await insertDraft(b.creator.id);
    const text = errorText(
      await juneFormat(a.ctx, {
        frame: { format: "demo_video", platform: "x", aspect: "9:16", resolution: "1080p" },
        draftId,
      }),
    );
    expect(text).toContain("draftId");
    // Neither the draft nor A's saved frames changed: the idea and the frame go together.
    expect((await planOf(draftId))?.video?.frames).toEqual(PLAN.frames);
    expect((await stored(a.creator.id)).frames).toEqual({});
  });

  it("frame refuses a draft in another format, or one not for that platform", async () => {
    const { creator, ctx } = await setup();
    const draftId = await insertDraft(creator.id);
    const wrongFormat = errorText(
      await juneFormat(ctx, {
        frame: { format: "talking_video", platform: "x", aspect: "9:16", resolution: "720p" },
        draftId,
      }),
    );
    expect(wrongFormat).toContain("Demo video");
    const xOnly = await insertDraft(creator.id, { igCaption: "" });
    const notForIg = errorText(
      await juneFormat(ctx, {
        frame: { format: "demo_video", platform: "instagram", aspect: "9:16", resolution: "720p" },
        draftId: xOnly,
      }),
    );
    expect(notForIg).toContain("not for Instagram");
    const legacy = await insertDraft(creator.id, { format: null, plan: null });
    expect(
      errorText(
        await juneFormat(ctx, {
          frame: { format: "demo_video", platform: "x", aspect: "16:9", resolution: "720p" },
          draftId: legacy,
        }),
      ),
    ).toContain("no video plan");
    expect((await stored(creator.id)).frames).toEqual({});
  });

  it("frame refuses resolution 2k for a video format and 720p for an image format", async () => {
    const { creator, ctx } = await setup();
    const video = errorText(
      await juneFormat(ctx, {
        frame: { format: "demo_video", platform: "x", aspect: "16:9", resolution: "2k" },
      }),
    );
    expect(video).toContain("720p or 1080p");
    const image = errorText(
      await juneFormat(ctx, {
        frame: { format: "carousel", platform: "x", aspect: "4:5", resolution: "720p" },
      }),
    );
    expect(image).toContain("2k or 4k");
    const aspect = errorText(
      await juneFormat(ctx, {
        frame: { format: "diagram", platform: "x", aspect: "9:16", resolution: "2k" },
      }),
    );
    expect(aspect).toContain("16:9, 1:1, 4:5 or 3:4");
    expect((await stored(creator.id)).frames).toEqual({});
  });

  it("frame refuses an Instagram carousel that isn't 1:1, 4:5 or 3:4", async () => {
    const { ctx } = await setup();
    const text = errorText(
      await juneFormat(ctx, {
        frame: { format: "carousel", platform: "instagram", aspect: "16:9", resolution: "2k" },
      }),
    );
    expect(text).toContain("1:1, 4:5 or 3:4");
    // 16:9 is fine for a carousel on X.
    success(
      await juneFormat(ctx, {
        frame: { format: "carousel", platform: "x", aspect: "16:9", resolution: "2k" },
      }),
    );
  });

  it("frame refuses text", async () => {
    const { ctx } = await setup();
    const text = errorText(
      await juneFormat(ctx, {
        frame: { format: "text", platform: "x", aspect: "16:9", resolution: "720p" },
      }),
    );
    expect(text).toContain("Text posts have no frame");
  });

  it("explains how to fix a bad call, and reconnects an unknown creator", async () => {
    const { ctx } = await setup();
    expect(errorText(await juneFormat(ctx, {}))).toContain("pick");
    expect(errorText(await juneFormat(ctx, { pick: "podcast" }))).toContain("june_format");
    expect(errorText(await juneFormat(ctx, { draftId: randomUUID(), pick: "diagram" }))).toContain(
      "draftId goes with frame",
    );
    expect(
      errorText(await juneFormat(ctx, { makeDefault: true, clearDefault: true, pick: "diagram" })),
    ).toContain("not both");
    const ghost: ToolCtx = { ...ctx, creatorId: "00000000-0000-4000-8000-000000000000" };
    expect(errorText(await juneFormat(ghost, { pick: "diagram" }))).toContain("reconnect");
  });
});
