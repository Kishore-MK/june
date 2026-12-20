/**
 * june_mark (app-only): the card reports what the creator did with a draft (plans/03).
 * Scoped to the creator; a draft already matched as posted keeps that status.
 */
import { and, eq, ne } from "drizzle-orm";
import { MarkInput } from "@/core/contracts";
import { drafts } from "@/db/schema";
import { fail, ok, type ToolCtx, type ToolResult } from "../ctx";
import type { MarkOutput } from "../schemas";
import { describeIssues } from "./issues";

export async function juneMark(ctx: ToolCtx, input: unknown): Promise<ToolResult<MarkOutput>> {
  const parsed = MarkInput.safeParse(input);
  if (!parsed.success) {
    return fail(
      describeIssues(
        parsed.error,
        "june_mark",
        'Send draftId (a uuid from june_show) and action "opened_x", "copied_ig" or "killed".',
      ),
    );
  }
  const { draftId, action } = parsed.data;
  const { db, creatorId } = ctx;

  const [row] = await db
    .update(drafts)
    .set({ status: action, updatedAt: ctx.now() })
    .where(
      and(eq(drafts.id, draftId), eq(drafts.creatorId, creatorId), ne(drafts.status, "posted")),
    )
    .returning({ status: drafts.status });
  if (row) return ok({ ok: true, draftId, status: row.status }, `Draft marked ${row.status}.`);

  const [existing] = await db
    .select({ status: drafts.status })
    .from(drafts)
    .where(and(eq(drafts.id, draftId), eq(drafts.creatorId, creatorId)))
    .limit(1);
  if (existing) {
    return ok(
      { ok: true, draftId, status: existing.status },
      "Draft was already posted; status kept.",
    );
  }
  return fail(
    "No draft with that draftId for this creator. Use a draftId from the june_show result.",
  );
}
