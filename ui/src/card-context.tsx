/**
 * What the view knows that the OpenUI program doesn't: which idea number a draftId is, and what the
 * creator already did with it. The view provides it around <Renderer>; components read it.
 * Without a provider every idea is untouched, so components render fine on their own (tests, SSR).
 */
import { createContext, useContext } from "react";
import type { TweakHow } from "./actions";

export interface IdeaState {
  opened?: boolean;
  /** "ok": copied to the clipboard; "manual": clipboard blocked, show a select-all box. */
  copied?: "ok" | "manual";
  killed?: boolean;
  /** Last rewrite the creator asked Claude for. */
  tweaked?: TweakHow;
}

export type RuleState = "idle" | "saving" | "accepted" | "rejected" | "error";

export interface CardView {
  /** 1-based position of the idea on the card, or null when the draftId is unknown. */
  ideaNumber(draftId: string): number | null;
  idea(draftId: string): IdeaState;
  rule(observationKey: string): RuleState;
  /** True while the card is a preview (tool input still streaming): actions are disabled. */
  preview: boolean;
  /** The creator's handles, for the post preview (avatar initial and @handle). */
  creator: { x: string | null; instagram: string | null };
  /** True once every idea on the card was skipped (the greeting stops saying posts are ready). */
  cleared: boolean;
}

export const idleCardView: CardView = {
  ideaNumber: () => null,
  idea: () => ({}),
  rule: () => "idle",
  preview: false,
  creator: { x: null, instagram: null },
  cleared: false,
};

export const CardViewContext = createContext<CardView>(idleCardView);

export function useCardView(): CardView {
  return useContext(CardViewContext);
}
