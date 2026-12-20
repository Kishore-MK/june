import { describe, expect, expectTypeOf, it } from "vitest";
import { type MonidClient, type MonidCtx, monidFor, validateMonidKey } from "./index";
import { KEY_REASONS } from "./validate";

describe("@/monid public contract", () => {
  it("keeps the stub signatures", () => {
    expectTypeOf(monidFor).toEqualTypeOf<(ctx: MonidCtx) => MonidClient>();
    expectTypeOf(validateMonidKey).toEqualTypeOf<
      (apiKey: string) => Promise<{ ok: true } | { ok: false; reason: string }>
    >();
    const client = monidFor({ creatorId: "00000000-0000-0000-0000-000000000000", apiKey: "k" });
    expect(Object.keys(client).sort()).toEqual(["spentTodayUsd", "trends", "userPosts"]);
  });

  it("rejects a malformed key without a network call", async () => {
    expect(await validateMonidKey("not a key")).toEqual({ ok: false, reason: KEY_REASONS.invalid });
  });

  it("keeps reasons short and free of scope jargon", () => {
    for (const reason of Object.values(KEY_REASONS)) {
      expect(reason.length).toBeLessThanOrEqual(90);
      expect(reason).not.toMatch(/scope|runs:|endpoint|HTTP|\d{3}/);
    }
  });
});
