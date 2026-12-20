import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { RememberOutput, type VoiceProfile } from "@/core/contracts";
import { creators, drafts, rules, voiceProfiles } from "@/db/schema";
import {
  cleanupCreators,
  closeDb,
  fakeCard,
  hasDb,
  makeCreator,
  makeCtx,
  testDb,
} from "./__fixtures__/harness";
import type { ToolResult } from "./ctx";
import { parseRemember } from "./schemas";
import { juneMark } from "./tools/mark";
import { MAX_ACTIVE_RULES } from "./tools/queries";
import { juneRemember } from "./tools/remember";
import { juneShow } from "./tools/show";
import { juneUiGuide } from "./tools/ui-guide";

const VOICE: VoiceProfile = {
  summary: "Home barista sharing simple coffee rituals.",
  niche: "home coffee",
  tone: ["warm"],
  do: ["show the cup"],
  dont: ["gatekeep gear"],
  keywords: ["home cafe"],
  hashtags: ["homecafe"],
};

function success<T>(r: ToolResult<T>): T {
  if (r.isError) throw new Error(`expected success, got: ${r.content[0]?.text}`);
  return r.structuredContent;
}

function errorText<T>(r: ToolResult<T>): string {
  if (!r.isError) throw new Error("expected an error result");
  return r.content[0]?.text ?? "";
}

// One connection for the whole file, closed once after every describe block.
afterAll(async () => {
  if (!hasDb) return;
  await cleanupCreators(testDb());
  await closeDb();
});

describe("parseRemember", () => {
  it("validates the flat tool input against the contract union", () => {
    expect(parseRemember({ kind: "handles", x: "@Some_One", instagram: undefined }).data).toEqual({
      kind: "handles",
      x: "some_one",
    });
    expect(parseRemember({ kind: "voice" }).success).toBe(false);
    expect(parseRemember({ kind: "nope" }).success).toBe(false);
  });
});

describe.skipIf(!hasDb)("june_remember", () => {
  const db = testDb();

  it("upserts the voice profile with version + 1", async () => {
    const creator = await makeCreator(db);
    const ctx = makeCtx(db, creator);
    const out = success(await juneRemember(ctx, { kind: "voice", voice: VOICE }));
    expect(RememberOutput.parse(out)).toEqual({ ok: true, rules: [], voiceSaved: true });
    const updated = { ...VOICE, tone: ["warm", "funny"] };
    success(await juneRemember(ctx, { kind: "voice", voice: updated }));
    const [row] = await db
      .select()
      .from(voiceProfiles)
      .where(eq(voiceProfiles.creatorId, creator.id));
    expect(row?.version).toBe(2);
    expect(row?.profile).toEqual(updated);
  });

  it("stores one decision per observation key; a reject keeps it out of rules", async () => {
    const creator = await makeCreator(db);
    const ctx = makeCtx(db, creator);
    const accepted = success(
      await juneRemember(ctx, {
        kind: "rule",
        decision: "accept",
        text: "End X posts with a question.",
        observationKey: "x:ends_with_question",
      }),
    );
    expect(accepted.rules.map((r) => r.text)).toEqual(["End X posts with a question."]);

    const rejected = success(
      await juneRemember(ctx, {
        kind: "rule",
        decision: "reject",
        text: "Keep X posts under 100 characters.",
        observationKey: "x:length_short",
      }),
    );
    expect(rejected.rules.map((r) => r.text)).toEqual(["End X posts with a question."]);

    // The creator changes their mind: still one row for that key.
    success(
      await juneRemember(ctx, {
        kind: "rule",
        decision: "reject",
        text: "End X posts with a question.",
        observationKey: "x:ends_with_question",
      }),
    );
    const rows = await db
      .select()
      .from(rules)
      .where(
        and(eq(rules.creatorId, creator.id), eq(rules.observationKey, "x:ends_with_question")),
      );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("rejected");
    expect(rows[0]?.decidedAt).not.toBeNull();
  });

  it("is idempotent for a rule the creator states themselves", async () => {
    const creator = await makeCreator(db);
    const ctx = makeCtx(db, creator);
    success(
      await juneRemember(ctx, { kind: "rule", decision: "accept", text: "No hashtags on X" }),
    );
    const out = success(
      await juneRemember(ctx, { kind: "rule", decision: "accept", text: "no hashtags on x" }),
    );
    expect(out.rules).toHaveLength(1);
  });

  it("needs an observation key to reject", async () => {
    const creator = await makeCreator(db);
    const text = errorText(
      await juneRemember(makeCtx(db, creator), { kind: "rule", decision: "reject", text: "x" }),
    );
    expect(text).toContain("observationKey");
  });

  it("removes a rule, scoped to the creator", async () => {
    const a = await makeCreator(db);
    const b = await makeCreator(db);
    const out = success(
      await juneRemember(makeCtx(db, a), { kind: "rule", decision: "accept", text: "Be brief" }),
    );
    const ruleId = out.rules[0]?.id ?? "";

    const stranger = errorText(await juneRemember(makeCtx(db, b), { kind: "remove_rule", ruleId }));
    expect(stranger).toContain("june_today");

    const removed = success(await juneRemember(makeCtx(db, a), { kind: "remove_rule", ruleId }));
    expect(removed.rules).toEqual([]);
    // Removing again is harmless (idempotent).
    success(await juneRemember(makeCtx(db, a), { kind: "remove_rule", ruleId }));

    const bad = errorText(await juneRemember(makeCtx(db, a), { kind: "remove_rule", ruleId: "1" }));
    expect(bad).toContain("ruleId");
  });

  it("caps active rules at 50", async () => {
    const creator = await makeCreator(db);
    await db.insert(rules).values(
      Array.from({ length: MAX_ACTIVE_RULES }, (_, i) => ({
        creatorId: creator.id,
        text: `rule ${i}`,
        status: "active" as const,
      })),
    );
    const ctx = makeCtx(db, creator);
    const text = errorText(
      await juneRemember(ctx, { kind: "rule", decision: "accept", text: "one more" }),
    );
    expect(text).toContain("remove_rule");
    const viaKey = errorText(
      await juneRemember(ctx, {
        kind: "rule",
        decision: "accept",
        text: "one more",
        observationKey: "x:has_number",
      }),
    );
    expect(viaKey).toContain("maximum");
    // Rejecting is always allowed.
    success(
      await juneRemember(ctx, {
        kind: "rule",
        decision: "reject",
        text: "one more",
        observationKey: "x:has_number",
      }),
    );
  });

  it("updates handles and validates them", async () => {
    const creator = await makeCreator(db);
    const ctx = makeCtx(db, creator);
    success(await juneRemember(ctx, { kind: "handles", instagram: "@Coffee.Lab" }));
    const [row] = await db.select().from(creators).where(eq(creators.id, creator.id));
    expect(row?.igHandle).toBe("coffee.lab");
    expect(row?.xHandle).toBe("demo_x");

    expect(errorText(await juneRemember(ctx, { kind: "handles", x: "bad handle!" }))).toContain(
      "x:",
    );
    expect(errorText(await juneRemember(ctx, { kind: "handles" }))).toContain("x and/or instagram");
  });

  it("explains every kind when the input is wrong", async () => {
    const creator = await makeCreator(db);
    const text = errorText(await juneRemember(makeCtx(db, creator), { kind: "voice" }));
    expect(text).toContain("Invalid june_remember input");
    expect(text).toContain('kind "voice" with voice');
  });
});

describe.skipIf(!hasDb)("june_mark", () => {
  const db = testDb();

  async function showOne(creatorCtx: ReturnType<typeof makeCtx>) {
    const res = await juneShow(creatorCtx, {
      drafts: [
        { xText: "A draft", igCaption: "A caption", trend: "evergreen", why: "w", score: 5 },
      ],
    });
    return success(res).draftIds[0] ?? "";
  }

  it("records the card action, scoped to the creator", async () => {
    const a = await makeCreator(db);
    const b = await makeCreator(db);
    const draftId = await showOne(makeCtx(db, a));

    expect(success(await juneMark(makeCtx(db, a), { draftId, action: "opened_x" }))).toEqual({
      ok: true,
      draftId,
      status: "opened_x",
    });
    const stranger = errorText(await juneMark(makeCtx(db, b), { draftId, action: "killed" }));
    expect(stranger).toContain("draftId");
    const [row] = await db.select().from(drafts).where(eq(drafts.id, draftId));
    expect(row?.status).toBe("opened_x");
  });

  it("keeps a posted draft posted", async () => {
    const creator = await makeCreator(db);
    const ctx = makeCtx(db, creator);
    const draftId = await showOne(ctx);
    await db.update(drafts).set({ status: "posted" }).where(eq(drafts.id, draftId));
    expect(success(await juneMark(ctx, { draftId, action: "killed" })).status).toBe("posted");
  });

  it("rejects bad input with a fix", async () => {
    const creator = await makeCreator(db);
    const text = errorText(await juneMark(makeCtx(db, creator), { draftId: "x", action: "liked" }));
    expect(text).toContain("opened_x");
  });
});

describe("june_ui_guide", () => {
  const fakeDb = {} as never;
  const creator = { id: "c", xHandle: null, igHandle: null, monidApiKey: "k" };

  it("returns the card's guide", async () => {
    const res = await juneUiGuide(makeCtx(fakeDb, creator));
    expect(success(res)).toEqual({ guide: "OpenUI guide: use PostCard(...)" });
  });

  it("points to the default card when the guide is unavailable", async () => {
    const card = fakeCard({
      uiGuide: () => {
        throw new Error("TODO");
      },
    });
    expect(errorText(await juneUiGuide(makeCtx(fakeDb, creator, { card })))).toContain(
      "without `layout`",
    );
  });
});
