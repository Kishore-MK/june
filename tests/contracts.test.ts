import { describe, expect, it } from "vitest";
import { DraftInput, Handle, RememberInput, TOOL_NAMES } from "@/core/contracts";

describe("contracts", () => {
  it("normalizes handles", () => {
    expect(Handle.parse(" @Kishore_MK ")).toBe("kishore_mk");
    expect(() => Handle.parse("bad handle!")).toThrow();
  });

  it("caps X drafts at 280 characters", () => {
    const base = { igCaption: "cap", trend: "evergreen", why: "because", score: 7 };
    expect(DraftInput.safeParse({ ...base, xText: "a".repeat(280) }).success).toBe(true);
    expect(DraftInput.safeParse({ ...base, xText: "a".repeat(281) }).success).toBe(false);
  });

  it("discriminates remember inputs", () => {
    const r = RememberInput.parse({
      kind: "rule",
      decision: "accept",
      text: "End with a question",
    });
    expect(r.kind).toBe("rule");
  });

  it("keeps tool names within 64 chars and namespaced", () => {
    for (const name of Object.values(TOOL_NAMES)) {
      expect(name.startsWith("june_")).toBe(true);
      expect(name.length).toBeLessThanOrEqual(64);
    }
  });
});
