/**
 * Tool-facing schemas that are not (yet) in src/core/contracts.ts.
 *
 * - RememberToolInput: Claude's API rejects a tool input_schema with oneOf/anyOf/allOf at the top
 *   level, which is what the contract's discriminated union becomes in JSON Schema. So the tool
 *   advertises this flat object and the handler validates it with the contract's RememberInput.
 * - MarkOutput, UiGuideInput, UiGuideOutput: the contracts define no schema for them.
 */
import { z } from "zod";
import { DraftStatus, RememberInput, VoiceProfile } from "@/core/contracts";

export const RememberToolInput = z.object({
  kind: z
    .enum(["voice", "rule", "remove_rule", "handles", "reel_video"])
    .describe(
      "voice: save the voice profile · rule: accept/reject a rule · remove_rule: delete an active rule · handles: fix the creator's handles · reel_video: save the finished Reel's video link on its draft",
    ),
  voice: VoiceProfile.optional().describe(
    "kind=voice: the full voice profile (replaces the old one)",
  ),
  decision: z.enum(["accept", "reject"]).optional().describe("kind=rule: the creator's decision"),
  text: z.string().min(1).max(200).optional().describe("kind=rule: the rule wording"),
  observationKey: z
    .string()
    .optional()
    .describe("kind=rule: the observation key from june_today (required to reject a proposal)"),
  ruleId: z.string().uuid().optional().describe("kind=remove_rule: id from june_today `rules`"),
  x: z.string().max(31).optional().describe("kind=handles: X handle, with or without @"),
  instagram: z.string().max(31).optional().describe("kind=handles: Instagram handle"),
  draftId: z.string().uuid().optional().describe("kind=reel_video: the draft id from june_show"),
  videoUrl: z
    .string()
    .max(2048)
    .optional()
    .describe("kind=reel_video: the finished video's http(s) link (e.g. from Higgsfield)"),
});
export type RememberToolInput = z.infer<typeof RememberToolInput>;

/** Validates the flat tool input against the contract's discriminated union. */
export function parseRemember(input: unknown) {
  const clean = Object.fromEntries(
    Object.entries((input ?? {}) as Record<string, unknown>).filter(([, v]) => v !== undefined),
  );
  return RememberInput.safeParse(clean);
}

export const MarkOutput = z.object({
  ok: z.literal(true),
  draftId: z.string().uuid(),
  status: DraftStatus,
});
export type MarkOutput = z.infer<typeof MarkOutput>;

export const UiGuideInput = z.object({});

export const UiGuideOutput = z.object({
  /** The OpenUI Lang prompt for June's component library. */
  guide: z.string(),
});
export type UiGuideOutput = z.infer<typeof UiGuideOutput>;
