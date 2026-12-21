/**
 * `next`: the harness prompt june_today hands back to Claude (≤ 600 chars, contract).
 * It is written by June, never built from post text, so it is safe to treat as instructions.
 */
import type { FormatState } from "@/core/contracts";
import { FORMAT_INFO } from "@/formats/catalog";

export const NEXT_MAX = 600;

export interface NextState {
  hasHandles: boolean;
  needsVoice: boolean;
  hasRecent: boolean;
  hasTrends: boolean;
  hasObservation: boolean;
  postedFromJune: number;
  hasFocus: boolean;
  /** The creator answered the dashboard onboarding questions (shown in `profile`). */
  hasOnboarding?: boolean;
  /** Which platforms the creator has a handle for: drafts are for those only. */
  platforms: { x: boolean; instagram: boolean };
  /**
   * Formats (plans/13): ask with the picker first, or write in `label` (this sitting's pick, else
   * their default; `isDefault` when it is the default).
   */
  format: { ask: boolean; label: string | null; isDefault: boolean };
}

/** NextState.format from june_today's format state: this sitting's pick wins over the default. */
export function nextFormat(state: FormatState): NextState["format"] {
  const using = state.current ?? state.default;
  return {
    ask: state.ask,
    label: using ? FORMAT_INFO[using].label : null,
    isDefault: using !== null && using === state.default,
  };
}

const ASK_FORMAT =
  "ask the format: call june_show with `ask` {suggested, why}; write the ideas in the format they pick.";

/** The format line once a format is known; null while June still has to ask. */
function formatLine(f: NextState["format"]): string | null {
  if (f.ask) return null;
  const which = f.label ? `Format: ${f.label}${f.isDefault ? " (their default)" : ""}. ` : "";
  return `${which}Video → \`video\`, diagram/carousel → \`image\`, text → xText (X only).`;
}

/** Only the creator's platforms (#42). */
function platformLine(p: NextState["platforms"]): string {
  if (p.x && !p.instagram) return "X only: xText, no igCaption.";
  if (p.instagram && !p.x) return "Instagram only: igCaption, no xText.";
  return "xText for X, igCaption for Instagram.";
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function buildNext(s: NextState): string {
  if (!s.hasHandles) {
    return 'No handles on file. Ask the creator for their X and/or Instagram handle, save them with june_remember kind "handles", then call june_today again.';
  }

  const parts: string[] = [];
  if (s.postedFromJune > 0) {
    parts.push("First say how the June drafts they posted did (`postedFromJune`).");
  }

  const drafts = [
    "write 3 drafts:",
    s.hasTrends ? "one on a topic in `trends`," : "one timely in their niche,",
    "one personal or evergreen, one inviting replies.",
    "Follow voice, rules and `profile`.",
    formatLine(s.format),
    platformLine(s.platforms),
  ]
    .filter((p): p is string => p !== null)
    .join(" ");

  // Voice first (it is saved before the conversation waits on the picker), then the format, then ideas.
  if (s.needsVoice) {
    parts.push(
      s.hasRecent
        ? 'First visit: write a VoiceProfile from `recent` (keywords are trend search terms) and save it with june_remember kind "voice". Then'
        : s.hasOnboarding
          ? 'No posts to read yet: write a VoiceProfile from their onboarding answers in `profile`, save it with june_remember kind "voice", then'
          : 'Their posts could not be read (see `warnings`). Ask their niche and tone in one line, save a VoiceProfile with june_remember kind "voice", then',
    );
    if (s.format.ask) parts.push(ASK_FORMAT, cap(drafts));
    else parts.push(drafts);
  } else {
    if (s.format.ask) parts.push(`${parts.length > 0 ? "Then" : "First"} ${ASK_FORMAT}`);
    parts.push(cap(drafts));
  }

  if (s.hasFocus) parts.push("Honor their focus.");
  if (s.hasObservation) {
    parts.push("Pass `observation` as ruleProposal {observationKey: key, text}.");
  }
  parts.push("Then call june_show.");

  const text = parts.join(" ");
  if (text.length <= NEXT_MAX) return text;
  // Never expected (every combination is tested), but the contract caps `next` at 600.
  return `${text.slice(0, NEXT_MAX - 1)}…`;
}
