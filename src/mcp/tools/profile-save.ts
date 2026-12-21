/**
 * june_profile_save (card-only, visibility ["app"]): the creator confirmed or fixed the profile
 * June learned from their posts ("What June learned about you" in the card). Validated with
 * OnboardingAnswers and stored in creators.onboarding, keeping startingFresh, plus confirmedAt.
 * Scoped to the signed-in creator: the creator id comes from the token, never from the input.
 */
import { eq } from "drizzle-orm";
import { z } from "zod";
import { ProfileDraft } from "@/core/contracts";
import { creators } from "@/db/schema";
import { isStartingFresh, OnboardingAnswers } from "@/site/onboarding/schema";
import { fail, ok, RECONNECT, type ToolCtx, type ToolResult } from "../ctx";
import { describeIssues } from "./issues";

export const PROFILE_SAVE_TOOL = "june_profile_save";

export const ProfileSaveInput = z.object({
  answers: ProfileDraft.omit({ evidence: true }),
});

export const ProfileSaveOutput = z.object({
  ok: z.literal(true),
  confirmedAt: z.string(),
});
export type ProfileSaveOutput = z.infer<typeof ProfileSaveOutput>;

/** True once the creator confirmed the profile in the card (creators.onboarding.confirmedAt). */
export function isProfileConfirmed(raw: unknown): boolean {
  if (typeof raw !== "object" || raw === null) return false;
  const at = (raw as { confirmedAt?: unknown }).confirmedAt;
  return typeof at === "string" && !Number.isNaN(Date.parse(at));
}

export async function juneProfileSave(
  ctx: ToolCtx,
  input: unknown,
): Promise<ToolResult<ProfileSaveOutput>> {
  const shape = ProfileSaveInput.safeParse(input);
  const [row] = await ctx.db
    .select({ onboarding: creators.onboarding })
    .from(creators)
    .where(eq(creators.id, ctx.creatorId))
    .limit(1);
  if (!row) return fail(RECONNECT);
  const startingFresh = isStartingFresh(row.onboarding);
  const answers = shape.success
    ? OnboardingAnswers.safeParse({ ...shape.data.answers, startingFresh })
    : null;
  if (!shape.success || !answers?.success) {
    const error = shape.success ? answers?.error : shape.error;
    return fail(
      describeIssues(
        error as z.ZodError,
        PROFILE_SAVE_TOOL,
        "Send answers {topics (2-200 chars), audience, goal, cadence {x, instagram}, tone (1-4), mainPlatform}.",
      ),
    );
  }
  const confirmedAt = ctx.now().toISOString();
  const previous =
    row.onboarding && typeof row.onboarding === "object"
      ? (row.onboarding as Record<string, unknown>)
      : {};
  await ctx.db
    .update(creators)
    .set({
      onboarding: { ...previous, ...answers.data, startingFresh, confirmedAt },
      updatedAt: ctx.now(),
    })
    .where(eq(creators.id, ctx.creatorId));
  return ok({ ok: true, confirmedAt }, "Profile saved. June will use it.");
}
