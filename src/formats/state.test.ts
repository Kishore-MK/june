import { describe, expect, it } from "vitest";
import { FORMAT_INFO, formatsFor, frameFor } from "./catalog";
import {
  applyDefault,
  applyFrame,
  applyPick,
  applySnooze,
  currentPick,
  formatState,
  readContentFormats,
  SITTING_MS,
  shouldOffer,
} from "./state";

const t0 = new Date("2026-12-22T10:00:00Z");
const later = (ms: number) => new Date(t0.getTime() + ms);

describe("format state", () => {
  it("reads null or junk as an empty state that asks", () => {
    expect(formatState(readContentFormats(null), t0)).toEqual({
      default: null,
      ask: true,
      current: null,
      picks: [],
      offerDefault: false,
      frames: {},
    });
    expect(readContentFormats({ default: "podcast" }).default).toBeNull();
  });

  it("doesn't ask again within the same sitting, and asks again after it", () => {
    const cf = applyPick(readContentFormats(null), "diagram", t0);
    expect(currentPick(cf, later(SITTING_MS - 1))).toBe("diagram");
    expect(formatState(cf, later(SITTING_MS - 1)).ask).toBe(false);
    expect(formatState(cf, later(SITTING_MS)).ask).toBe(true);
  });

  it("keeps the last 3 picks and counts all of them", () => {
    let cf = readContentFormats(null);
    for (const f of ["text", "diagram", "carousel", "demo_video"] as const)
      cf = applyPick(cf, f, t0);
    expect(cf.picks.map((p) => p.format)).toEqual(["diagram", "carousel", "demo_video"]);
    expect(cf.pickCount).toBe(4);
  });

  it("offers a default after the same format twice, never for text", () => {
    const one = applyPick(readContentFormats(null), "demo_video", t0);
    expect(shouldOffer(one)).toBe(false);
    expect(shouldOffer(applyPick(one, "demo_video", t0))).toBe(true);
    const text = applyPick(applyPick(readContentFormats(null), "text", t0), "text", t0);
    expect(shouldOffer(text)).toBe(false);
    expect(applyDefault(text, "text")).toBeNull();
  });

  it("after Not yet, offers again only after two more matching picks", () => {
    let cf = applyPick(applyPick(readContentFormats(null), "demo_video", t0), "demo_video", t0);
    cf = applySnooze(cf);
    expect(shouldOffer(cf)).toBe(false);
    cf = applyPick(cf, "demo_video", t0);
    expect(shouldOffer(cf)).toBe(false);
    cf = applyPick(cf, "demo_video", t0);
    expect(shouldOffer(cf)).toBe(true);
  });

  it("a default stops the asking and the offer", () => {
    const cf = applyDefault(readContentFormats(null), "podcast_clip");
    expect(cf && formatState(cf, t0)).toMatchObject({
      default: "podcast_clip",
      ask: false,
      offerDefault: false,
    });
  });

  it("saved frames win over June's recommendation, asked frames win over both", () => {
    const cf = applyFrame(readContentFormats(null), "demo_video", "x", {
      aspect: "9:16",
      resolution: "1080p",
    });
    expect(frameFor("demo_video", "x", undefined, cf.frames)).toEqual({
      aspect: "9:16",
      resolution: "1080p",
    });
    expect(frameFor("demo_video", "instagram", undefined, cf.frames)).toEqual(
      FORMAT_INFO.demo_video.recommended.instagram,
    );
    expect(
      frameFor("demo_video", "x", { x: { aspect: "1:1", resolution: "720p" } }, cf.frames),
    ).toEqual({
      aspect: "1:1",
      resolution: "720p",
    });
    expect(frameFor("text", "x", undefined, cf.frames)).toBeNull();
  });

  it("recommends 16:9 on X and 9:16 on Instagram for demos and podcast clips", () => {
    for (const f of ["demo_video", "podcast_clip"] as const) {
      expect(FORMAT_INFO[f].recommended.x).toEqual({ aspect: "16:9", resolution: "720p" });
      expect(FORMAT_INFO[f].recommended.instagram).toEqual({ aspect: "9:16", resolution: "720p" });
    }
  });

  it("offers text only with an X handle", () => {
    expect(formatsFor({ x: false, instagram: true })).not.toContain("text");
    expect(formatsFor({ x: true, instagram: false })).toContain("text");
  });
});
