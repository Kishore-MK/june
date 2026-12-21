/**
 * Deterministic OpenUI Lang for the default June card. Pure (no React, no env), so the server and
 * the card view (for the streaming preview) share it.
 */
import type {
  CardMeta,
  Format,
  FormatState,
  ImagePlan,
  MediaItem,
  ReelPlan,
  VideoPlan,
} from "@/core/contracts";

/** What draftsToOpenUI reads. `Omit<CardMeta, "openui">` fits; so do partial preview drafts. */
export interface CardContent {
  drafts: ReadonlyArray<{
    id: string;
    /** Absent (or "") when the idea is not for X. */
    xText?: string | undefined;
    /** Absent (or "") when the idea is not for Instagram; a Reel's caption otherwise. */
    igCaption?: string | undefined;
    trend: string;
    why: string;
    score: number;
    status?: CardMeta["drafts"][number]["status"];
    reel?: ReelPlan | undefined;
    /** The content format (plans/13); absent on older drafts. */
    format?: Format | undefined;
    video?: VideoPlan | undefined;
    image?: ImagePlan | undefined;
    media?: MediaItem[] | undefined;
  }>;
  ruleProposal?: { observationKey: string; text: string } | undefined;
  creator?: { x: string | null; instagram: string | null } | undefined;
  /** What June learned about the creator (ProfileDraft); shown first as ProfileCard. */
  profile?: Record<string, unknown> | undefined;
  /** True for the streaming preview: the header says June is still writing. */
  preview?: boolean;
  /** The format picker (june_show `ask`): shown instead of the ideas. */
  ask?: { suggested: Format; why: string } | undefined;
  /** Format state: the picker's default offer reads offerDefault and the last pick. */
  format?: Pick<FormatState, "offerDefault" | "picks"> | undefined;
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

/**
 * Any JSON value as OpenUI Lang: objects with identifier keys, arrays, olString strings, numbers
 * and booleans. Used for a draft's Reel plan, the PostCard's last argument.
 */
export function olValue(value: unknown): string {
  if (typeof value === "string") return olString(value);
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "0";
  if (typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return `[${value.map(olValue).join(", ")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value).filter(([, v]) => v !== undefined);
    const key = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : olString(k));
    return `{${entries.map(([k, v]) => `${key(k)}: ${olValue(v)}`).join(", ")}}`;
  }
  return "null";
}

export function olReel(reel: ReelPlan): string {
  return olValue(reel);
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
/** The subline above the format picker. */
export const PICKER_SUBTITLE = "Pick one and June writes the ideas";
export const PREVIEW_SUBTITLE = "June is reading your posts and today's trends";

/**
 * A video or image idea's plan, PostCard's 8th argument (plans/14 Task 3). Null for text and for
 * older drafts (no format, or a Reel without a video plan): those render as before.
 */
export function cardPlan(d: CardContent["drafts"][number]): Record<string, unknown> | null {
  if (!d.format || (!d.video && !d.image)) return null;
  return {
    format: d.format,
    ...(d.video ? { video: d.video } : {}),
    ...(d.image ? { image: d.image } : {}),
    ...(d.media?.length ? { media: d.media } : {}),
  };
}

/** The picker: what to make today, June's pick first (FormatPicker in ui/src/library.tsx). */
function pickerLines(meta: CardContent, ask: NonNullable<CardContent["ask"]>): string {
  const last = meta.format?.picks.at(-1);
  const args = [olString(ask.suggested), olString(ask.why)];
  args.push(String(meta.format?.offerDefault === true), last ? olString(last) : "null");
  return [
    "root = Stack([header, picker])",
    `header = CardHeader(${olString(cardTitle(meta.creator))}, ${olString(PICKER_SUBTITLE)})`,
    `picker = FormatPicker(${args.join(", ")})`,
  ].join("\n");
}

/**
 * The default card: greeting, an optional "June noticed…" rule, then 1-3 PostCards (the card view
 * shows consecutive PostCards as a swipeable deck). With `ask`, only the format picker.
 */
export function draftsToOpenUI(meta: CardContent): string {
  if (meta.ask) return pickerLines(meta, meta.ask);
  const ideas = meta.drafts.filter((d) => d.status !== "killed").slice(0, MAX_CARD_IDEAS);
  const children = ["header"];
  const title = meta.preview ? PREVIEW_TITLE : cardTitle(meta.creator);
  const subtitle = meta.preview
    ? PREVIEW_SUBTITLE
    : meta.profile && ideas.length === 0
      ? "Here's what June learned from your posts"
      : cardSubtitle(ideas.length);
  const lines: string[] = [`header = CardHeader(${olString(title)}, ${olString(subtitle)})`];

  if (meta.profile) {
    children.push("profile");
    lines.push(`profile = ProfileCard(${olValue(meta.profile)})`);
  }

  const rule = meta.ruleProposal;
  if (rule?.text.trim()) {
    children.push("rule");
    lines.push(`rule = RuleProposal(${olString(rule.observationKey)}, ${olString(rule.text)})`);
  }

  ideas.forEach((d, i) => {
    const name = `idea${i + 1}`;
    children.push(name);
    const args = [d.id, d.xText ?? "", d.igCaption ?? "", d.trend, d.why].map(olString);
    args.push(olNumber(d.score));
    const plan = cardPlan(d);
    if (d.reel || plan) args.push(d.reel ? olReel(d.reel) : "null");
    if (plan) args.push(olValue(plan));
    lines.push(`${name} = PostCard(${args.join(", ")})`);
  });

  if (ideas.length === 0 && !meta.profile) {
    children.push("empty");
    lines.push(
      `empty = Text(${olString("Ask June for fresh ideas whenever you're ready.")}, "muted")`,
    );
  }

  return [`root = Stack([${children.join(", ")}])`, ...lines].join("\n");
}
