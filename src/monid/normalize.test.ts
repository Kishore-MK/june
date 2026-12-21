import { describe, expect, it } from "vitest";
import {
  looksLikeGiveaway as giveaway,
  igKind,
  igShortcode,
  rowsAt,
  safeUrl,
  toCount,
  toIso,
  toViews,
} from "./normalize";

describe("normalize helpers", () => {
  it("reads epoch seconds, epoch ms, ISO and X's legacy date", () => {
    expect(toIso(1766000000)).toBe("2025-12-17T19:33:20.000Z");
    expect(toIso(1766000000000)).toBe("2025-12-17T19:33:20.000Z");
    expect(toIso("1766000000")).toBe("2025-12-17T19:33:20.000Z");
    expect(toIso("2026-12-07T20:31:23Z")).toBe("2026-12-07T20:31:23.000Z");
    expect(toIso("2026-11-07T18:35:41+00:00")).toBe("2026-11-07T18:35:41.000Z");
    expect(toIso("Fri Sep 25 14:25:51 +0000 2026")).toBe("2026-09-25T14:25:51.000Z");
    expect(toIso("Fri Sep 25 14:25:51 +0530 2026")).toBe("2026-09-25T08:55:51.000Z");
    expect(toIso("not a date")).toBeNull();
    expect(toIso(null)).toBeNull();
    expect(toIso(0)).toBeNull();
  });

  it("turns unknown counts into 0 and unknown views into null", () => {
    expect(toCount(12)).toBe(12);
    expect(toCount("1,204")).toBe(1204);
    expect(toCount(null)).toBe(0);
    expect(toCount(-3)).toBe(0);
    expect(toCount(2.6)).toBe(3);
    expect(toViews(undefined)).toBeNull();
    expect(toViews(null)).toBeNull();
    expect(toViews(0)).toBe(0);
  });

  it("keeps only http(s) URLs", () => {
    expect(safeUrl("https://x.com/a/status/1")).toBe("https://x.com/a/status/1");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("")).toBeNull();
  });

  it("extracts Instagram shortcodes", () => {
    expect(igShortcode("https://www.instagram.com/reel/Dfc1mYxFevS/")).toBe("Dfc1mYxFevS");
    expect(igShortcode("https://www.instagram.com/p/ABC_def-1/?img_index=1")).toBe("ABC_def-1");
    expect(igShortcode("https://www.instagram.com/someone/p/XYZ/")).toBe("XYZ");
    expect(igShortcode("https://example.com/p/XYZ/")).toBeNull();
  });

  it("maps Instagram media types", () => {
    expect(igKind("video", "clips")).toBe("reel");
    expect(igKind("image", "carousel_container")).toBe("carousel");
    expect(igKind("video", null)).toBe("video");
    expect(igKind("image", "feed")).toBe("image");
    expect(igKind(undefined, undefined)).toBe("post");
  });

  it("finds the first array along the given paths", () => {
    expect(rowsAt({ data: { tweets: [1] } }, [["rows"], ["data", "tweets"]])).toEqual([1]);
    expect(rowsAt([2], [["rows"], []])).toEqual([2]);
    expect(rowsAt({ rows: "nope" }, [["rows"]])).toBeNull();
  });
});

describe("looksLikeGiveaway", () => {
  it("catches giveaway and contest posts in the languages seen in real results", () => {
    for (const t of [
      "⚠️CHRISTMAS GIVEAWAY! 🎄 1 iPhone 18",
      "#CONCOURS JOUR 19 🎄 Gagnez un smartphone",
      "Sorteo de un iPhone",
      "RT & follow to win",
      "retweet to win a Pixel",
      "Big airdrop today",
    ])
      expect(giveaway(t)).toBe(true);
  });
  it("leaves normal posts alone", () => {
    for (const t of [
      "Phones got boring this year",
      "I give away my secrets in this video",
      "Winter is here",
      "Concourse level at the airport",
    ])
      expect(giveaway(t)).toBe(false);
  });
});
