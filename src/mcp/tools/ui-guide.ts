/**
 * june_ui_guide: the OpenUI Lang prompt for June's own component library (plans/03, the
 * Skybridge pattern). The model reads it, then passes `layout` to june_show.
 */
import { fail, ok, type ToolCtx, type ToolResult } from "../ctx";
import type { UiGuideOutput } from "../schemas";

export async function juneUiGuide(ctx: ToolCtx): Promise<ToolResult<UiGuideOutput>> {
  let guide: string;
  try {
    guide = ctx.card.uiGuide();
  } catch {
    return fail(
      "The custom-layout guide isn't available right now. Call june_show without `layout` to use the default card.",
    );
  }
  return ok({ guide }, guide);
}
