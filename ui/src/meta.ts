/**
 * Reading what the server sent: CardMeta from the june_show result `_meta`, and the streaming
 * preview from the tool input. Pure functions, unit-tested in Node.
 */
import { draftsToOpenUI } from "@/card/openui-lang";
import { CardMeta, type Draft, Format, ImagePlan, ReelPlan, VideoPlan } from "@/core/contracts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * CardMeta from a tool result. The tools workstream puts CardMeta at the top of `_meta`
 * (plans/03); `_meta.june` is accepted too. Invalid drafts are dropped instead of failing the card.
 */
export function readCardMeta(result: { _meta?: unknown } | null | undefined): CardMeta | null {
  const raw = result?._meta;
  const candidate = isRecord(raw) && typeof raw.openui === "string" ? raw : null;
  const nested = isRecord(raw) && isRecord(raw.june) ? raw.june : null;
  const source = candidate ?? (nested && typeof nested.openui === "string" ? nested : null);
  if (!source) return null;

  const parsed = CardMeta.safeParse(source);
  if (parsed.success) return parsed.data;

  const drafts = Array.isArray(source.drafts) ? source.drafts : [];
  return {
    openui: source.openui as string,
    drafts: drafts.flatMap((d) => {
      const one = CardMeta.shape.drafts.element.safeParse(d);
      return one.success ? [one.data] : [];
    }),
    ruleProposal: CardMeta.shape.ruleProposal.safeParse(source.ruleProposal).data,
    creator: CardMeta.shape.creator.safeParse(source.creator).data ?? { x: null, instagram: null },
    dashboardUrl: CardMeta.shape.dashboardUrl.safeParse(source.dashboardUrl).data,
    ask: CardMeta.shape.ask.safeParse(source.ask).data,
    format: CardMeta.shape.format.safeParse(source.format).data,
  };
}

export interface ResolvedDraft {
  draft: Draft | null;
  /** 1-based idea number on the card. */
  number: number;
}

/**
 * Finds the draft a PostCard or action refers to: a saved draft id, or the idea number "1".."3"
 * that model-written layouts use (see ui/src/prompt-options.ts).
 */
export function resolveDraft(
  meta: CardMeta | null | undefined,
  draftId: string,
): ResolvedDraft | null {
  const drafts = meta?.drafts ?? [];
  const index = drafts.findIndex((d) => d.id === draftId);
  if (index >= 0) return { draft: drafts[index] ?? null, number: index + 1 };
  if (/^[1-9]$/.test(draftId)) {
    const n = Number(draftId);
    if (!meta) return { draft: null, number: n };
    const draft = drafts[n - 1];
    if (draft) return { draft, number: n };
  }
  return null;
}

/** Text from a tool result's content blocks (for error messages). */
export function resultText(result: { content?: unknown } | null | undefined): string {
  const content = Array.isArray(result?.content) ? result.content : [];
  return content
    .filter((c): c is { type: "text"; text: string } => isRecord(c) && typeof c.text === "string")
    .map((c) => c.text)
    .join("\n")
    .trim();
}

const asString = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * OpenUI for the streaming preview, from june_show's (possibly partial) input: the model's own
 * `layout` when it sent one, the picker for `ask`, else the default card from the drafts so far.
 * Null when there is nothing to show yet. A plan shows once it is complete (it parses).
 */
export function previewOpenUI(args: Record<string, unknown> | undefined): string | null {
  if (!args) return null;
  if (typeof args.layout === "string" && args.layout.trim()) return args.layout;
  const ask = CardMeta.shape.ask.safeParse(args.ask).data;
  if (ask) return draftsToOpenUI({ preview: true, drafts: [], ask });
  const drafts = (Array.isArray(args.drafts) ? args.drafts : [])
    .filter(isRecord)
    .map((d, i) => ({
      id: String(i + 1),
      xText: asString(d.xText),
      igCaption: asString(d.igCaption),
      trend: asString(d.trend) || "…",
      why: asString(d.why),
      score: typeof d.score === "number" ? d.score : 0,
      reel: ReelPlan.safeParse(d.reel).data,
      format: Format.safeParse(d.format).data,
      video: VideoPlan.safeParse(d.video).data,
      image: ImagePlan.safeParse(d.image).data,
    }))
    .filter((d) => d.xText || d.igCaption || d.reel || d.video || d.image);
  if (!drafts.length) return null;
  const rule = isRecord(args.ruleProposal) ? args.ruleProposal : null;
  return draftsToOpenUI({
    preview: true,
    drafts,
    ruleProposal:
      rule && typeof rule.text === "string"
        ? { observationKey: asString(rule.observationKey), text: rule.text }
        : undefined,
  });
}
