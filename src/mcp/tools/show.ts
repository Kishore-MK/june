/**
 * june_show: stores the drafts (idempotent) and renders the June card (plans/03).
 * structuredContent stays tiny; everything the card needs goes in `_meta` (CardMeta).
 */
import { createHash } from "node:crypto";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import {
  CardMeta,
  type Draft,
  type DraftInput,
  ReelPlan,
  ShowInput,
  type ShowOutput,
  VideoUrl,
} from "@/core/contracts";
import { drafts, rules } from "@/db/schema";
import { trimText } from "@/learn";
import { fail, ok, RECONNECT, type ToolCtx, type ToolResult } from "../ctx";
import { describeIssues } from "./issues";
import { creatorHandles } from "./queries";

/** sha256(creatorId + xText + igCaption): showing the same draft twice stores one row (plans/04). */
export function idemKey(creatorId: string, d: Pick<DraftInput, "xText" | "igCaption">): string {
  return createHash("sha256").update(`${creatorId}\n${d.xText}\n${d.igCaption}`).digest("hex");
}

export async function juneShow(ctx: ToolCtx, input: unknown): Promise<ToolResult<ShowOutput>> {
  const parsed = ShowInput.safeParse(input);
  if (!parsed.success) {
    return fail(
      describeIssues(
        parsed.error,
        "june_show",
        "Send 1–3 drafts (or a profile, or both), each with xText (≤ 280 chars), igCaption (≤ 2200), trend, why (≤ 160) and an integer score 1–10, plus an optional reel { hook ≤ 120, shots: 1–6 × { prompt ≤ 400, seconds 2–15, onScreenText? ≤ 80 }, caption ≤ 2200, audio? ≤ 120 }, then call june_show again.",
      ),
    );
  }
  const { db, creatorId } = ctx;
  const { layout } = parsed.data;

  const creator = await creatorHandles(db, creatorId);
  if (!creator) return fail(RECONNECT);

  // Store idempotently: insert what is new, then read back every row for these drafts. A draft
  // shown again with a Reel plan gains it; one shown again without keeps the plan it has.
  // A profile-only card (profile, no drafts) stores nothing here.
  const keyed = (parsed.data.drafts ?? []).map((d) => ({ d, key: idemKey(creatorId, d) }));
  const unique = [...new Map(keyed.map((k) => [k.key, k])).values()];
  if (unique.length > 0) {
    await db
      .insert(drafts)
      .values(
        unique.map(({ d, key }) => ({ ...d, creatorId, status: "shown" as const, idemKey: key })),
      )
      .onConflictDoUpdate({
        target: drafts.idemKey,
        set: { reel: sql`coalesce(excluded.reel, ${drafts.reel})` },
      });
  }
  const rows =
    unique.length === 0
      ? []
      : await db
          .select()
          .from(drafts)
          .where(
            and(
              eq(drafts.creatorId, creatorId),
              inArray(
                drafts.idemKey,
                unique.map((u) => u.key),
              ),
            ),
          );
  const byKey = new Map(rows.map((r) => [r.idemKey, r]));
  const cardDrafts: Draft[] = [];
  for (const { key } of unique) {
    const r = byKey.get(key);
    if (!r) throw new Error("draft row missing after insert");
    // jsonb and text come back untyped: a plan or link that no longer validates is left out.
    const reel = ReelPlan.safeParse(r.reel).data;
    const videoUrl = VideoUrl.safeParse(r.videoUrl).data;
    cardDrafts.push({
      id: r.id,
      xText: r.xText,
      igCaption: r.igCaption,
      trend: r.trend,
      why: r.why,
      score: r.score,
      status: r.status,
      ...(reel ? { reel } : {}),
      ...(videoUrl ? { videoUrl } : {}),
    });
  }

  // A pattern the creator already decided is never proposed again, even if the model passes it.
  let ruleProposal = parsed.data.ruleProposal;
  let proposalSkipped = false;
  if (ruleProposal) {
    const [decided] = await db
      .select({ id: rules.id })
      .from(rules)
      .where(
        and(
          eq(rules.creatorId, creatorId),
          eq(rules.observationKey, ruleProposal.observationKey),
          ne(rules.status, "proposed"),
        ),
      )
      .limit(1);
    if (decided) {
      ruleProposal = undefined;
      proposalSkipped = true;
    }
  }

  const profile = parsed.data.profile;
  const base: Omit<CardMeta, "openui"> = {
    drafts: cardDrafts,
    ...(ruleProposal ? { ruleProposal } : {}),
    creator,
    ...(profile ? { profile } : {}),
  };

  let openui: string | null = null;
  let usedCustomLayout = false;
  let layoutErrors: string[] = [];
  if (layout?.trim()) {
    try {
      const check = ctx.card.validateOpenUI(layout);
      if (check.ok) {
        openui = layout;
        usedCustomLayout = true;
      } else {
        layoutErrors = check.errors.length > 0 ? check.errors : ["the layout did not parse"];
      }
    } catch {
      layoutErrors = ["June could not check this layout right now, so the default card was used"];
    }
  }
  if (openui === null) {
    try {
      openui = ctx.card.draftsToOpenUI(base);
    } catch {
      return fail(
        "June saved the drafts but could not build the card. Show the drafts to the creator as plain text this time; calling june_show again may work later.",
      );
    }
  }
  layoutErrors = layoutErrors.slice(0, 5).map((e) => trimText(e, 300));

  const n = cardDrafts.length;
  const notes = [
    n > 0
      ? `Showing ${n} draft${n === 1 ? "" : "s"} in the June card; the creator posts from there (June never posts for them).`
      : "Showing the June card.",
  ];
  if (profile) {
    notes.push(
      "The profile is shown first: the creator taps Looks right or edits it; the card saves it and tells you.",
    );
  }
  if (usedCustomLayout) notes.push("Custom layout used.");
  if (layoutErrors.length > 0) {
    notes.push(
      `Custom layout rejected (${layoutErrors.join("; ")}); the default card was shown. Fix the layout using june_ui_guide, or omit layout.`,
    );
  }
  if (proposalSkipped) notes.push("Rule proposal skipped: the creator already decided that one.");

  const output: ShowOutput = {
    draftIds: cardDrafts.map((d) => d.id),
    usedCustomLayout,
    layoutErrors,
  };
  // Card chrome, not part of the OpenUI program: a bad or missing URL just hides the link.
  const dashboardUrl = CardMeta.shape.dashboardUrl.safeParse(ctx.dashboardUrl()).data;
  const meta: CardMeta = { openui, ...base, ...(dashboardUrl ? { dashboardUrl } : {}) };
  return ok(output, trimText(notes.join(" "), 1000), meta);
}
