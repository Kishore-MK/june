/**
 * `next`: the harness prompt june_today hands back to Claude (≤ 600 chars, contract).
 * It is written by June, never built from post text, so it is safe to treat as instructions.
 */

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
}

/** The format line: only the creator's platforms, and Instagram always as a Reel. */
function formatFor(p: NextState["platforms"]): string {
  if (p.x && !p.instagram) return "X only (no Instagram handle): xText ≤ 280 chars, no `reel`.";
  if (p.instagram && !p.x) {
    return "Instagram only (no X handle): each draft a Reel (`reel`, ≤ 5 hashtags), no `xText`.";
  }
  return "X: xText ≤ 280 chars. Instagram: a `reel` (≤ 5 hashtags), never a caption alone.";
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
    "write 3 drafts with different angles:",
    s.hasTrends ? "one riding a topic in `trends`," : "one on something timely in their niche,",
    "one personal or evergreen, one inviting replies.",
    "Follow voice, rules and `profile`.",
    formatFor(s.platforms),
  ].join(" ");

  if (s.needsVoice) {
    parts.push(
      s.hasRecent
        ? 'First visit: write a VoiceProfile from `recent` (summary, niche, tone, do, dont, keywords for trend search, hashtags) and save it with june_remember kind "voice". Then'
        : s.hasOnboarding
          ? 'No posts to read yet: write a VoiceProfile from their onboarding answers in `profile`, save it with june_remember kind "voice", then'
          : 'Their posts could not be read (see `warnings`). Ask for their niche and tone in one sentence, write a VoiceProfile from it, save it with june_remember kind "voice", then',
    );
    parts.push(drafts);
  } else {
    parts.push(cap(drafts));
  }

  if (s.hasFocus) parts.push("Honor their focus.");
  if (s.hasObservation) {
    parts.push("Pass `observation` to june_show as ruleProposal {observationKey: key, text}.");
  }
  parts.push("Then call june_show.");

  const text = parts.join(" ");
  if (text.length <= NEXT_MAX) return text;
  // Never expected (every combination is tested), but the contract caps `next` at 600.
  return `${text.slice(0, NEXT_MAX - 1)}…`;
}
