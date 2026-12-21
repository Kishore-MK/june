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
export function idemKey(creatorId: string, d: { xText: string; igCaption: string }): string {
  return createHash("sha256").update(`${creatorId}\n${d.xText}\n${d.igCaption}`).digest("hex");
}

const SHOW_HINT =
  "Send 1–3 drafts (or a profile, or both). Each has trend, why (≤ 160) and an integer score 1–10, plus xText (≤ 280 chars) when the creator has an X handle and reel { hook ≤ 120, broll or aroll, caption ≤ 2200, audio? } when they have an Instagram handle. Then call june_show again.";

/**
 * What is wrong with each draft's platforms, or [] when nothing is. A draft is for X when it has
 * xText and for Instagram when it has a Reel plan; it must be for at least one platform, only for
 * platforms the creator has a handle for, and an Instagram idea is always a Reel.
 */
export function platformProblems(
  list: DraftInput[],
  creator: { x: string | null; instagram: string | null },
): string[] {
  const problems: string[] = [];
  list.forEach((d, i) => {
    const at = `drafts.${i}`;
    if (d.igCaption && !d.reel) {
      problems.push(
        `${at}: Instagram ideas are Reels. Send reel (its caption is the Instagram caption) instead of igCaption alone.`,
      );
    }
    if (!d.xText && !d.reel && !d.igCaption) {
      problems.push(`${at}: send xText for X and/or reel for Instagram.`);
    }
    if (d.xText && !creator.x) {
      problems.push(`${at}: the creator has no X handle, so leave out xText.`);
    }
    if ((d.reel || d.igCaption) && !creator.instagram) {
      problems.push(`${at}: the creator has no Instagram handle, so leave out reel and igCaption.`);
    }
  });
  return problems;
}

/** The texts stored for a draft: "" for a platform it is not for; the Reel's caption for Instagram. */
function storedTexts(d: DraftInput): { xText: string; igCaption: string } {
  return { xText: d.xText ?? "", igCaption: d.reel?.caption ?? d.igCaption ?? "" };
}

export async function juneShow(ctx: ToolCtx, input: unknown): Promise<ToolResult<ShowOutput>> {
  const parsed = ShowInput.safeParse(input);
  if (!parsed.success) {
    return fail(describeIssues(parsed.error, "june_show", SHOW_HINT));
  }
  const { db, creatorId } = ctx;
  const { layout } = parsed.data;

  const creator = await creatorHandles(db, creatorId);
  if (!creator) return fail(RECONNECT);
  const problems = platformProblems(parsed.data.drafts ?? [], creator);
  if (problems.length > 0) {
    return fail(
      trimText(`june_show: ${problems.slice(0, 6).join(" ")} Then call june_show again.`, 1000),
    );
  }

  // Store idempotently: insert what is new, then read back every row for these drafts. A draft
  // shown again with a Reel plan gains it; one shown again without keeps the plan it has.
  // A profile-only card (profile, no drafts) stores nothing here.
  const keyed = (parsed.data.drafts ?? []).map((input) => {
    const d = { ...input, ...storedTexts(input) };
    return { d, key: idemKey(creatorId, d) };
  });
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
      ...(r.xText ? { xText: r.xText } : {}),
      ...(r.igCaption ? { igCaption: r.igCaption } : {}),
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
