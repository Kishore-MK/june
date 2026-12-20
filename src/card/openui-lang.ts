/**
 * Deterministic OpenUI Lang for the default June card. Pure (no React, no env), so the server and
 * the card view (for the streaming preview) share it.
 */
import type { CardMeta } from "@/core/contracts";

/** What draftsToOpenUI reads. `Omit<CardMeta, "openui">` fits; so do partial preview drafts. */
export interface CardContent {
  drafts: ReadonlyArray<{
    id: string;
    xText: string;
    igCaption: string;
    trend: string;
    why: string;
    score: number;
    status?: CardMeta["drafts"][number]["status"];
  }>;
  ruleProposal?: { observationKey: string; text: string } | undefined;
  creator?: { x: string | null; instagram: string | null } | undefined;
  /** True for the streaming preview: the header says June is still writing. */
  preview?: boolean;
}

export const MAX_CARD_IDEAS = 3;

/**
 * An OpenUI Lang string literal. JSON escaping is what the lang-core lexer reads back (it
 * JSON.parses double-quoted strings). Backticks and line separators are escaped too, so post text
 * can never look like a ``` fence or split a statement.
 */
export function olString(value: string): string {
  return JSON.stringify(value).replace(/[`\u2028\u2029]/g, (c) => {
    return `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`;
  });
}

function olNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return String(Math.max(0, Math.min(10, Math.round(value))));
}

/** The greeting: "Hey @maya 👋" (X handle first, then Instagram). */
export function cardTitle(creator: CardContent["creator"]): string {
  const handle = creator?.x ?? creator?.instagram ?? null;
  return handle ? `Hey @${handle} 👋` : "Hey there 👋";
}

/** The subline under the greeting; the card view sets "ready" in the serif accent. */
export function cardSubtitle(ideas: number): string {
  if (ideas === 0) return "All caught up for today";
  return ideas === 1 ? "1 post ready for today" : `${ideas} posts ready for today`;
}

export const PREVIEW_TITLE = "Writing your posts…";
export const PREVIEW_SUBTITLE = "June is reading your posts and today's trends";

/**
 * The default card: greeting, an optional "June noticed…" rule, then 1-3 PostCards (the card view
 * shows consecutive PostCards as a swipeable deck).
 */
export function draftsToOpenUI(meta: CardContent): string {
  const ideas = meta.drafts.filter((d) => d.status !== "killed").slice(0, MAX_CARD_IDEAS);
  const children = ["header"];
  const title = meta.preview ? PREVIEW_TITLE : cardTitle(meta.creator);
  const subtitle = meta.preview ? PREVIEW_SUBTITLE : cardSubtitle(ideas.length);
  const lines: string[] = [`header = CardHeader(${olString(title)}, ${olString(subtitle)})`];

  const rule = meta.ruleProposal;
  if (rule?.text.trim()) {
    children.push("rule");
    lines.push(`rule = RuleProposal(${olString(rule.observationKey)}, ${olString(rule.text)})`);
  }

  ideas.forEach((d, i) => {
    const name = `idea${i + 1}`;
    children.push(name);
    const args = [d.id, d.xText, d.igCaption, d.trend, d.why].map(olString);
    lines.push(`${name} = PostCard(${args.join(", ")}, ${olNumber(d.score)})`);
  });

  if (ideas.length === 0) {
    children.push("empty");
    lines.push(
      `empty = Text(${olString("Ask June for fresh ideas whenever you're ready.")}, "muted")`,
    );
  }

  return [`root = Stack([${children.join(", ")}])`, ...lines].join("\n");
}
