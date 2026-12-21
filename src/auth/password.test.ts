import { describe, expect, it } from "vitest";
import {
  checkPassword,
  dummyVerify,
  hashPassword,
  parseName,
  parseUsername,
  verifyPassword,
} from "./password";

describe("password hashing (scrypt)", () => {
  it("hashes into a self-describing string and verifies only the right password", async () => {
    const hash = await hashPassword("plum kettle river 42");
    expect(hash).toMatch(/^scrypt\$ln=17,r=8,p=1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    expect(hash).not.toContain("plum");
    expect(await verifyPassword("plum kettle river 42", hash)).toBe(true);
    expect(await verifyPassword("plum kettle river 43", hash)).toBe(false);
    // A fresh salt every time.
    expect(await hashPassword("plum kettle river 42")).not.toBe(hash);
  });

  it("normalizes Unicode (NFC) before hashing", async () => {
    const composed = "caf\u00e9 au lait every day";
    const decomposed = "cafe\u0301 au lait every day";
    expect(await verifyPassword(decomposed, await hashPassword(composed))).toBe(true);
  });

  it("refuses malformed or out-of-bounds hashes instead of throwing", async () => {
    for (const bad of [
      "",
      "plain",
      "scrypt$ln=30,r=8,p=1$c2FsdHNhbHQ=$aGFzaA==",
      "bcrypt$whatever",
      "scrypt$ln=17,r=8,p=1$c2FsdHNhbHQ=$c2hvcnQ=",
    ]) {
      expect(await verifyPassword("anything at all here", bad)).toBe(false);
    }
  });

  it("dummy verify always fails", async () => {
    expect(await dummyVerify("plum kettle river 42")).toBe(false);
  });
});

describe("account field rules", () => {
  it("usernames: 3-24 of a-z 0-9 _ . , stored lowercase", () => {
    expect(parseUsername("  Mia.Chen_2 ")).toEqual({ ok: true, value: "mia.chen_2" });
    expect(parseUsername("@ravi")).toEqual({ ok: true, value: "ravi" });
    for (const bad of ["", "ab", "a".repeat(25), "has space", "dash-name", "émile", "a/b"]) {
      expect(parseUsername(bad).ok).toBe(false);
    }
  });

  it("names: 1-60 characters, trimmed", () => {
    expect(parseName("  Mia   Chen ")).toEqual({ ok: true, value: "Mia Chen" });
    expect(parseName("").ok).toBe(false);
    expect(parseName("   ").ok).toBe(false);
    expect(parseName("x".repeat(61)).ok).toBe(false);
    expect(parseName("a\u0007b").ok).toBe(false);
  });

  it("passwords: NIST minimum 15 code points, no composition rules", () => {
    expect(checkPassword("short one")).toMatchObject({ ok: false, code: "short" });
    expect(checkPassword("plum kettle river 42")).toMatchObject({ ok: true });
    // Lowercase letters only is fine: no composition rules.
    expect(checkPassword("allsmalllettershere")).toMatchObject({ ok: true });
    // Code points, not UTF-16 units: 15 emoji count as 15 characters.
    expect(checkPassword("🌞".repeat(8)).ok).toBe(false);
    expect(checkPassword("x".repeat(129))).toMatchObject({ ok: false, code: "long" });
  });

  it("passwords: blocklist, repeats and context-specific words", () => {
    for (const weak of [
      "123456789012345",
      "Password Password",
      "aaaaaaaaaaaaaaaa",
      "abcabcabcabcabcabc",
      "junejunejunejune",
    ]) {
      expect(checkPassword(weak)).toMatchObject({ ok: false, code: "common" });
    }
    expect(checkPassword("miachen12345678", { username: "miachen" })).toMatchObject({
      ok: false,
      code: "common",
    });
    expect(
      checkPassword("ravisharmaravisharma", { name: "Ravi Sharma", username: "rs" }),
    ).toMatchObject({ ok: false, code: "common" });
  });
});
