/**
 * "Ask June" buttons: each opens a new chat in the creator's own Claude with the request typed in
 * (they still press send). `https://claude.ai/new?q=` fills the composer without sending; the
 * documented form is Claude Desktop's `claude://claude.ai/new?q=` (support.claude.com/en/articles/
 * 14729294). A link can't switch a connector on, so every prompt names June: without it, Claude
 * may answer from another connector.
 */
export interface AskJune {
  id: "today" | "results" | "week" | "voice";
  label: string;
  /** One short line under the label: what June does with it. */
  hint: string;
  prompt: string;
}

export const ASK_JUNE: readonly AskJune[] = [
  {
    id: "today",
    label: "What should I post today?",
    hint: "Today’s trends, in your voice",
    prompt: "June, what should I post today? Show me your ideas in the June card.",
  },
  {
    id: "results",
    label: "How did my posts do?",
    hint: "What worked, and why",
    prompt: "June, how did my recent posts do, and what is working for me?",
  },
  {
    id: "week",
    label: "Plan my week",
    hint: "X and Instagram, day by day",
    prompt: "June, plan my X and Instagram posts for this week, in a week view.",
  },
  {
    id: "voice",
    label: "Fix my voice",
    hint: "Tell June how you really sound",
    prompt: "June, update my voice. I sound like this: ",
  },
];

/** The prompt behind the top bar's "Ask June in Claude" button. */
export const TODAY_PROMPT = ASK_JUNE[0]?.prompt ?? "June, what should I post today?";

/** First chat after adding June: June learns the creator's voice from their public posts. */
export const FIRST_PROMPT = "Hi June! Set me up and tell me what I should post today.";

/** A new chat in the creator's own Claude (web) with `prompt` in the message box, not sent. */
export function claudeChatLink(prompt: string): string {
  return `https://claude.ai/new?q=${encodeURIComponent(prompt)}`;
}

/** The same in Claude Desktop (documented `claude://` scheme). */
export function claudeAppLink(prompt: string): string {
  return `claude://claude.ai/new?q=${encodeURIComponent(prompt)}`;
}
