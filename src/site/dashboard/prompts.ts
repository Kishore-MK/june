/**
 * "Ask June" buttons: each opens a new chat in the creator's own Claude with the request typed in
 * (they still press send). `https://claude.ai/new?q=` fills the composer without sending; the
 * documented form is Claude Desktop's `claude://claude.ai/new?q=` (support.claude.com/en/articles/
 * 14729294). A link can't switch a connector on, so every prompt names June: without it, Claude
 * may answer from another connector.
 */
export interface AskJune {
  id: string;
  emoji: string;
  label: string;
  tone: "peach" | "lilac" | "mint" | "sun";
  prompt: string;
}

export const ASK_JUNE: readonly AskJune[] = [
  {
    id: "today",
    emoji: "✍️",
    label: "What should I post today?",
    tone: "peach",
    prompt: "June, what should I post today? Show me your ideas in the June card.",
  },
  {
    id: "results",
    emoji: "📈",
    label: "How did my posts do?",
    tone: "mint",
    prompt: "June, how did my recent posts do, and what is working for me?",
  },
  {
    id: "week",
    emoji: "🗓️",
    label: "Plan my week",
    tone: "lilac",
    prompt: "June, plan my X and Instagram posts for this week, in a week view.",
  },
  {
    id: "voice",
    emoji: "🎙️",
    label: "Fix my voice",
    tone: "sun",
    prompt: "June, update my voice. I sound like this: ",
  },
];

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
