/**
 * What the view knows that the OpenUI program doesn't: which idea number a draftId is, and what the
 * creator already did with it. The view provides it around <Renderer>; components read it.
 * Without a provider every idea is untouched, so components render fine on their own (tests, SSR).
 */
import { createContext, useContext } from "react";
import type { Draft, Format, FormatState, Frame, MediaItem, Platform } from "@/core/contracts";
import type { TweakHow } from "./actions";

/** Where Make this Reel is for one idea (June makes it on the creator's Higgsfield account). */
export type ReelUi =
  | { step: "checking" }
  | { step: "confirm"; credits: number | null; seconds: number | null; clips?: number | null }
  | { step: "starting" }
  | { step: "making" }
  | { step: "slow" }
  | { step: "done"; videoUrl: string; videoUrls?: string[] }
  | { step: "failed"; reason: string }
  | { step: "connect"; url: string | null };

/**
 * Make for one platform (june_make): cost check, confirm, making, done. Like ReelUi, plus how
 * many shots or images and what was made (plans/13).
 */
export type MakeUi =
  | { step: "checking" }
  | { step: "confirm"; credits: number | null; count: number | null }
  | { step: "starting" }
  | { step: "making" }
  | { step: "slow" }
  | { step: "done"; media: MediaItem[] }
  | { step: "failed"; reason: string }
  | { step: "connect"; url: string | null };

/** The format picker: one tap, then the optional "Make it your default?" line. */
export type PickerUi =
  | { step: "idle" }
  | { step: "saving"; format: Format }
  | { step: "picked"; format: Format; offer: boolean; error?: string }
  | { step: "defaulting"; format: Format }
  | { step: "defaulted"; format: Format }
  | { step: "snoozed"; format: Format }
  | { step: "error"; reason: string };

export interface IdeaState {
  opened?: boolean;
  /** "ok": copied to the clipboard; "manual": clipboard blocked, show a select-all box. */
  copied?: "ok" | "manual";
  killed?: boolean;
  /** Last rewrite the creator asked Claude for. */
  tweaked?: TweakHow;
  /** Make this Reel progress; undefined until the creator taps it (or after Cancel). */
  reel?: ReelUi;
  /** Frames the creator set on this card (saved with june_format), by platform. */
  frames?: Partial<Record<Platform, Frame>>;
  /** Why the last frame change didn't save. */
  frameError?: string;
  /** Make progress per platform (june_make). */
  make?: Partial<Record<Platform, MakeUi>>;
}

export type RuleState = "idle" | "saving" | "accepted" | "rejected" | "error";

/** "What June learned about you": idle until Looks right or Save, then saving → saved | error. */
export type ProfileState = "idle" | "saving" | "saved" | "error";

export interface CardView {
  /** 1-based position of the idea on the card, or null when the draftId is unknown. */
  ideaNumber(draftId: string): number | null;
  idea(draftId: string): IdeaState;
  /** The saved draft (server data: its Reel plan and finished video link), or null. */
  draft(draftId: string): Draft | null;
  rule(observationKey: string): RuleState;
  profile: ProfileState;
  /** True while the card is a preview (tool input still streaming): actions are disabled. */
  preview: boolean;
  /** The creator's handles, for the post preview (avatar initial and @handle). */
  creator: { x: string | null; instagram: string | null };
  /** True once every idea on the card was skipped (the greeting stops saying posts are ready). */
  cleared: boolean;
  /** Format state from the server: the default (for the "Format · Change" chip) and saved frames. */
  format: FormatState | null;
  /** The format picker's progress. */
  picker: PickerUi;
}

export const idleCardView: CardView = {
  ideaNumber: () => null,
  idea: () => ({}),
  draft: () => null,
  rule: () => "idle",
  profile: "idle",
  preview: false,
  creator: { x: null, instagram: null },
  cleared: false,
  format: null,
  picker: { step: "idle" },
};

export const CardViewContext = createContext<CardView>(idleCardView);

export function useCardView(): CardView {
  return useContext(CardViewContext);
}
