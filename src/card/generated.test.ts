import { buildOpenUIArtifacts } from "@ui/openui-artifacts";
import { describe, expect, it } from "vitest";
import { JUNE_LIBRARY_SCHEMA, JUNE_ROOT, JUNE_UI_PROMPT } from "./generated/openui";

// src/card/generated/openui.ts is committed so `npm run check` works on a clean checkout, and the
// server never loads React. This test fails when ui/src/library.tsx or ui/src/prompt-options.ts
// changed without regenerating it.
const HOW_TO_FIX =
  "Stale generated OpenUI module. Run: scripts/dc npx tsx ui/scripts/gen-openui.ts";

describe("src/card/generated/openui.ts", () => {
  const fresh = buildOpenUIArtifacts();

  it("matches the library's root", () => {
    expect(JUNE_ROOT, HOW_TO_FIX).toBe(fresh.root);
  });

  it("matches library.toJSONSchema()", () => {
    expect(JSON.parse(JSON.stringify(JUNE_LIBRARY_SCHEMA)), HOW_TO_FIX).toEqual(
      JSON.parse(JSON.stringify(fresh.schema)),
    );
  });

  it("matches library.prompt(junePromptOptions)", () => {
    expect(JUNE_UI_PROMPT === fresh.prompt, HOW_TO_FIX).toBe(true);
  });
});
