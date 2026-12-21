/**
 * june_remember: the only way June's memory changes from chat or the card (plans/04).
 * Voice is upserted with version+1. A rule decision is one row per observation key per creator
 * (unique index + upsert), so a rejected pattern is never proposed again.
 */
import { and, eq, sql } from "drizzle-orm";
import type { RememberOutput } from "@/core/contracts";
import { creators, drafts, rules, voiceProfiles } from "@/db/schema";
import { fail, ok, RECONNECT, type ToolCtx, type ToolResult } from "../ctx";
import { parseRemember } from "../schemas";
import { describeIssues } from "./issues";
import {
  activeRules,
  countActiveRules,
  creatorHandles,
  loadVoice,
  MAX_ACTIVE_RULES,
} from "./queries";

const HINT =
  'Use kind "voice" with voice; kind "rule" with decision and text (plus observationKey when answering a proposal); kind "remove_rule" with ruleId; kind "handles" with x and/or instagram; or kind "reel_video" with draftId (from june_show) and videoUrl (the finished video\'s https link). Then call june_remember again.';

const TOO_MANY_RULES = `This creator already has ${MAX_ACTIVE_RULES} active rules (the maximum). Ask which one to drop, remove it with june_remember kind "remove_rule", then try again.`;

export async function juneRemember(
  ctx: ToolCtx,
  input: unknown,
): Promise<ToolResult<RememberOutput>> {
  const parsed = parseRemember(input);
  if (!parsed.success) return fail(describeIssues(parsed.error, "june_remember", HINT));
  const r = parsed.data;
  const { db, creatorId } = ctx;
  const now = ctx.now();

  if (!(await creatorHandles(db, creatorId))) return fail(RECONNECT);

  switch (r.kind) {
    case "voice": {
      await db
        .insert(voiceProfiles)
        .values({ creatorId, profile: r.voice, version: 1, updatedAt: now })
        .onConflictDoUpdate({
          target: voiceProfiles.creatorId,
          set: { profile: r.voice, version: sql`${voiceProfiles.version} + 1`, updatedAt: now },
        });
      break;
    }

    case "rule": {
      const status = r.decision === "accept" ? "active" : "rejected";
      if (r.observationKey) {
        if (status === "active" && (await countActiveRules(db, creatorId)) >= MAX_ACTIVE_RULES) {
          const [same] = await db
            .select({ status: rules.status })
            .from(rules)
            .where(and(eq(rules.creatorId, creatorId), eq(rules.observationKey, r.observationKey)));
          if (same?.status !== "active") return fail(TOO_MANY_RULES);
        }
        await db
          .insert(rules)
          .values({
            creatorId,
            text: r.text,
            status,
            observationKey: r.observationKey,
            decidedAt: now,
          })
          .onConflictDoUpdate({
            target: [rules.creatorId, rules.observationKey],
            targetWhere: sql`${rules.observationKey} is not null`,
            set: { text: r.text, status, decidedAt: now },
          });
        break;
      }
      if (r.decision === "reject") {
        return fail(
          'To reject a proposed rule, pass its observationKey (june_today `observation.key`). To drop a rule the creator already has, use kind "remove_rule" with its ruleId.',
        );
      }
      // A rule the creator wrote: idempotent on its text.
      const [existing] = await db
        .select({ id: rules.id })
        .from(rules)
        .where(
          and(
            eq(rules.creatorId, creatorId),
            eq(rules.status, "active"),
            sql`lower(${rules.text}) = lower(${r.text})`,
          ),
        )
        .limit(1);
      if (!existing) {
        if ((await countActiveRules(db, creatorId)) >= MAX_ACTIVE_RULES)
          return fail(TOO_MANY_RULES);
        await db
          .insert(rules)
          .values({ creatorId, text: r.text, status: "active", decidedAt: now });
      }
      break;
    }

    case "remove_rule": {
      const [row] = await db
        .update(rules)
        .set({ status: "removed", decidedAt: now })
        .where(and(eq(rules.id, r.ruleId), eq(rules.creatorId, creatorId)))
        .returning({ id: rules.id });
      if (!row) {
        return fail(
          "No rule with that ruleId for this creator. Call june_today and use an id from its `rules` list.",
        );
      }
      break;
    }

    case "handles": {
      if (r.x === undefined && r.instagram === undefined) {
        return fail(
          'Pass x and/or instagram (the handle, with or without @) with kind "handles", then call june_remember again.',
        );
      }
      await db
        .update(creators)
        .set({
          ...(r.x !== undefined ? { xHandle: r.x } : {}),
          ...(r.instagram !== undefined ? { igHandle: r.instagram } : {}),
          updatedAt: now,
        })
        .where(eq(creators.id, creatorId));
      break;
    }

    case "reel_video": {
      // Scoped to the creator: another creator's draftId matches no row.
      const [row] = await db
        .update(drafts)
        .set({ videoUrl: r.videoUrl, updatedAt: now })
        .where(and(eq(drafts.id, r.draftId), eq(drafts.creatorId, creatorId)))
        .returning({ id: drafts.id });
      if (!row) {
        return fail(
          "No draft with that draftId for this creator. Use the draftId from the Make this Reel message or the june_show result, then call june_remember again.",
        );
      }
      break;
    }
  }

  const [rulesNow, voice] = await Promise.all([
    activeRules(db, creatorId),
    loadVoice(db, creatorId),
  ]);
  // voiceSaved: a voice profile is on file for this creator after this call.
  const out: RememberOutput = { ok: true, rules: rulesNow, voiceSaved: voice !== null };
  const text =
    r.kind === "reel_video"
      ? `Video saved on draft ${r.draftId}. To let the creator watch and post it from the card, call june_show with this idea again (same format, plan, xText and igCaption). ${JSON.stringify(out)}`
      : JSON.stringify(out);
  return ok(out, text);
}
