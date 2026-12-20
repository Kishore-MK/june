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
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function buildNext(s: NextState): string {
  if (!s.hasHandles) {
    return 'No handles on file. Ask the creator for their X and/or Instagram handle, save them with june_remember kind "handles", then call june_today again.';
  }

  const parts: string[] = [];
  if (s.postedFromJune > 0) {
    parts.push("First tell them how the June drafts they posted did (`postedFromJune`).");
  }

  const drafts = [
    "write 3 drafts with different angles:",
    s.hasTrends ? "one riding a topic in `trends`," : "one on something timely in their niche,",
    "one personal or evergreen, one inviting replies.",
    "Follow the voice and every rule. X ≤ 280 chars; IG caption with line breaks, ≤ 5 hashtags.",
  ].join(" ");

  if (s.needsVoice) {
    parts.push(
      s.hasRecent
        ? 'First visit: write a VoiceProfile from `recent` (summary, niche, tone, do, dont, keywords for trend search, hashtags) and save it with june_remember kind "voice". Then'
        : 'Their posts could not be read (see `warnings`). Ask the creator to describe their niche and tone in a sentence, write a VoiceProfile from that, save it with june_remember kind "voice", then',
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
