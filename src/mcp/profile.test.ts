import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { CardMeta, ProfileDraft, ShowInput, ShowOutput } from "@/core/contracts";
import { creators, drafts } from "@/db/schema";
import { readOnboarding } from "@/site/onboarding/schema";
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
import { isProfileConfirmed, juneProfileSave } from "./tools/profile-save";
import { juneShow } from "./tools/show";

const PROFILE = {
  topics: "AI agents and indie hacking",
  audience: "Solo founders",
  goal: "grow",
  cadence: { x: 7, instagram: 3 },
  tone: ["nerdy", "honest"],
  mainPlatform: "x",
  evidence: { topics: "8 of your last 20 posts are about AI agents" },
} as const;

function success<T>(r: ToolResult<T>) {
  if (r.isError) throw new Error(`expected success, got: ${r.content[0]?.text}`);
  return r;
}

function errorText<T>(r: ToolResult<T>): string {
  if (!r.isError) throw new Error("expected an error result");
  return r.content[0]?.text ?? "";
}

describe("ProfileDraft", () => {
  it("accepts a full or sparse profile with short evidence", () => {
    expect(ProfileDraft.safeParse(PROFILE).success).toBe(true);
    expect(ProfileDraft.safeParse({ topics: "Coffee" }).success).toBe(true);
  });

  it("rejects long evidence, unknown goals, more than 4 tones and out-of-range cadence", () => {
    const long = { ...PROFILE, evidence: { topics: "x".repeat(121) } };
    expect(ProfileDraft.safeParse(long).success).toBe(false);
    expect(ProfileDraft.safeParse({ ...PROFILE, goal: "fame" }).success).toBe(false);
    const tones = ["funny", "bold", "calm", "warm", "nerdy"];
    expect(ProfileDraft.safeParse({ ...PROFILE, tone: tones }).success).toBe(false);
    expect(ProfileDraft.safeParse({ ...PROFILE, cadence: { x: 30 } }).success).toBe(false);
    expect(ProfileDraft.safeParse({ ...PROFILE, topics: "x" }).success).toBe(false);
  });

  it("lets june_show take a profile without drafts, but not nothing", () => {
    expect(ShowInput.safeParse({ profile: PROFILE }).success).toBe(true);
    expect(ShowInput.safeParse({}).success).toBe(false);
  });

  it("reads confirmedAt", () => {
    expect(isProfileConfirmed({ confirmedAt: "2026-12-21T06:00:00.000Z" })).toBe(true);
    expect(isProfileConfirmed({ topics: "x" })).toBe(false);
    expect(isProfileConfirmed(null)).toBe(false);
  });
});

afterAll(async () => {
  if (!hasDb) return;
  await cleanupCreators(testDb());
  await closeDb();
});

describe.skipIf(!hasDb)("june_show with a profile / june_profile_save", () => {
  const db = testDb();

  it("shows a profile-only card: no drafts stored, the profile in _meta", async () => {
    const creator = await makeCreator(db);
    const card = fakeCard();
    const res = success(await juneShow(makeCtx(db, creator, { card }), { profile: PROFILE }));
    expect(ShowOutput.parse(res.structuredContent).draftIds).toEqual([]);
    const meta = CardMeta.parse(res._meta);
    expect(meta.profile).toEqual(PROFILE);
    expect(meta.drafts).toEqual([]);
    expect(card.draftsToOpenUI.mock.calls[0]?.[0]).toMatchObject({ profile: PROFILE });
    const rows = await db.select().from(drafts).where(eq(drafts.creatorId, creator.id));
    expect(rows).toHaveLength(0);
  });

  it("saves the answers for this creator, keeps startingFresh and adds confirmedAt", async () => {
    const creator = await makeCreator(db);
    await db
      .update(creators)
      .set({ onboarding: { startingFresh: true, extra: "kept" } })
      .where(eq(creators.id, creator.id));
    const now = new Date("2026-12-21T06:30:00.000Z");
    const { evidence: _e, ...answers } = PROFILE;
    const ctx = makeCtx(db, creator, { now: () => now });
    const res = success(await juneProfileSave(ctx, { answers }));
    expect(res.structuredContent).toEqual({ ok: true, confirmedAt: now.toISOString() });
    const [row] = await db.select().from(creators).where(eq(creators.id, creator.id));
    expect(row?.onboarding).toMatchObject({
      ...answers,
      startingFresh: true,
      extra: "kept",
      confirmedAt: now.toISOString(),
    });
    expect(readOnboarding(row?.onboarding)).toMatchObject({
      topics: answers.topics,
      startingFresh: true,
    });
    expect(isProfileConfirmed(row?.onboarding)).toBe(true);
  });

  it("rejects invalid answers with a fix, and only ever writes the signed-in creator", async () => {
    const a = await makeCreator(db);
    const b = await makeCreator(db);
    const bad = await juneProfileSave(makeCtx(db, a), { answers: { topics: "" } });
    expect(errorText(bad)).toContain("june_profile_save");
    const { evidence: _e, ...answers } = PROFILE;
    // The creator id comes from the token: a creatorId in the input is ignored.
    success(await juneProfileSave(makeCtx(db, a), { answers, creatorId: b.id }));
    const [rowB] = await db.select().from(creators).where(eq(creators.id, b.id));
    expect(rowB?.onboarding ?? null).toBeNull();
  });
});
