import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { CardMeta, type DraftInput, ShowOutput } from "@/core/contracts";
import { drafts, rules } from "@/db/schema";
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

const DRAFTS: DraftInput[] = [
  {
    xText: "Hot take: the best dev tool is the one you delete. What did you remove this week?",
    reel: REEL,
    trend: "dev tools",
    why: "Rides the dev tools trend and invites replies",
    score: 8,
  },
  {
    xText: "I shipped a tiny CLI today. 40 lines, saves me 10 minutes a day.",
    reel: {
      ...REEL,
      hook: "40 lines, 10 minutes a day",
      caption: "Tiny tools, big wins.\n\n#indiehacker",
    },
    trend: "evergreen",
    why: "Personal story with a concrete number",
    score: 7,
  },
  {
    xText: "What's one tool you'd never give up?",
    reel: { ...REEL, hook: "One tool, forever", caption: "Tell me your one tool 👇" },
    trend: "evergreen",
    why: "Easy to answer, invites replies",
    score: 6,
  },
];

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

  it("stores an X-only idea for a creator without Instagram, and a Reel-only one without X", async () => {
    const xOnly = await makeCreator(db, { igHandle: null });
    const one = { trend: "evergreen", why: "Short and plain", score: 6 };
    const res = success(
      await juneShow(makeCtx(db, xOnly), { drafts: [{ ...one, xText: "On X" }] }),
    );
    const [x] = CardMeta.parse(res._meta).drafts;
    expect(x?.xText).toBe("On X");
    expect(x?.igCaption).toBeUndefined();
    expect(x?.reel).toBeUndefined();

    const igOnly = await makeCreator(db, { xHandle: null });
    const res2 = success(await juneShow(makeCtx(db, igOnly), { drafts: [{ ...one, reel: REEL }] }));
    const [ig] = CardMeta.parse(res2._meta).drafts;
    expect(ig?.xText).toBeUndefined();
    expect(ig?.reel?.hook).toBe(REEL.hook);
    // The Reel's caption is the Instagram caption.
    expect(ig?.igCaption).toBe(REEL.caption);
  });

  it("refuses ideas for a platform the creator has no handle for, and stores nothing", async () => {
    const both = { xText: "Hi there", reel: REEL, trend: "t", why: "w", score: 5 };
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

  it("refuses an Instagram idea without a Reel plan, and an idea for no platform", async () => {
    const creator = await makeCreator(db);
    const captionOnly = { xText: "Hi", igCaption: "cap", trend: "t", why: "w", score: 5 };
    const text = errorText(await juneShow(makeCtx(db, creator), { drafts: [captionOnly] }));
    expect(text).toContain("Instagram ideas are Reels");
    const none = errorText(
      await juneShow(makeCtx(db, creator), { drafts: [{ trend: "t", why: "w", score: 5 }] }),
    );
    expect(none).toContain("xText");
    expect(none).toContain("reel");
  });

  it("tells the model to reconnect for an unknown creator", async () => {
    const creator = await makeCreator(db);
    const ghost = { ...creator, id: "00000000-0000-4000-8000-000000000000" };
    expect(errorText(await juneShow(makeCtx(db, ghost), { drafts: DRAFTS }))).toBe(RECONNECT);
  });
});
