/**
 * June's custom OpenUI actions. A PostCard's buttons and any model-written `Button(...)` fire them
 * as `@Name(...)` steps; the renderer hands them to the view's `onAction`, which talks to the host
 * (open link, clipboard, sendMessage) and to June's tools (june_mark, june_remember).
 *
 * The card's own Reel steps (ConfirmReel, CancelReel, WatchReel, ConnectHiggsfield, OpenDashboard)
 * are fired only by PostCard and handled in host-actions.ts, so they stay out of the prompt.
 *
 * No React here, so the prompt generator and the server can import it.
 */
import { defineAction } from "@openuidev/lang-core";
import { z } from "zod";

export const PostOnX = defineAction({
  name: "PostOnX",
  description: "Opens X's composer with the text filled in. The creator still taps Post on X.",
  params: z.object({ draftId: z.string(), text: z.string() }),
});

export const CopyForIG = defineAction({
  name: "CopyForIG",
  description: "Copies the Instagram caption, then opens Instagram unless open is false.",
  params: z.object({ draftId: z.string(), caption: z.string(), open: z.boolean().optional() }),
});

export const MakeReel = defineAction({
  name: "MakeReel",
  description: "Makes the idea's Reel on the creator's Higgsfield account (shows the cost first).",
  params: z.object({ draftId: z.string() }),
});

export const Tweak = defineAction({
  name: "Tweak",
  description: 'Asks Claude to rewrite one idea, how = "spicier" or "shorter".',
  params: z.object({ draftId: z.string(), how: z.enum(["spicier", "shorter"]) }),
});

export const KillIdea = defineAction({
  name: "KillIdea",
  description: "Removes one idea from the card and tells June the creator passed on it.",
  params: z.object({ draftId: z.string() }),
});

export const AnswerRule = defineAction({
  name: "AnswerRule",
  description:
    'Saves the creator\'s answer to a rule June proposed, decision = "accept" or "reject".',
  params: z.object({
    observationKey: z.string(),
    text: z.string(),
    decision: z.enum(["accept", "reject"]),
  }),
});

export const juneActions = [PostOnX, CopyForIG, MakeReel, Tweak, KillIdea, AnswerRule] as const;

export type JuneActionName = (typeof juneActions)[number]["name"];
export type TweakHow = z.infer<typeof Tweak.params>["how"];
export type RuleDecision = z.infer<typeof AnswerRule.params>["decision"];
