/**
 * june_research: endpoint readers (documented-shape fixtures for sft; a trimmed real run for X),
 * ranking, URL safety, the not-connected path, partial failures, caching and the 8k size cap.
 * Monid is always mocked: runMonidFor is passed in as a fake.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import xSearchReal from "@/monid/fixtures/real/anyapi_twitter.search.json";
import type { MonidRequest, MonidResult } from "@/monid/for-creator";
import { clean, dedupe, firstWords, openerStyle, pickTop, rank, score } from "./analyze";
import tiktokFixture from "./fixtures/sft_free_tiktok_search.json";
import ytSearchFixture from "./fixtures/sft_free_youtube_search.json";
import transcriptFixture from "./fixtures/sft_free_youtube_transcript.json";
import { cacheKey, clearResearchCache, MAX_RESULT_CHARS, planSearches, research } from "./run";
import { ResearchOutput } from "./schema";
import {
  type Candidate,
  tiktokSearch,
  xVideoSearch,
  youtubeId,
  youtubeSearch,
  youtubeTranscript,
} from "./sources";

const NOW = new Date("2026-12-21T06:00:00.000Z");
const CREATOR = "00000000-0000-4000-8000-000000000001";

function fakeRun(
  answers: Record<string, MonidResult | ((req: MonidRequest) => MonidResult)>,
): ReturnType<typeof vi.fn<(id: string, req: MonidRequest) => Promise<MonidResult>>> {
  return vi.fn(async (_id: string, req: MonidRequest) => {
    const a = answers[req.endpoint];
    if (!a) return { ok: false, reason: "failed", message: `no fake for ${req.endpoint}` };
    return typeof a === "function" ? a(req) : a;
  });
}

const okOut = (output: unknown, costUsd = 0): MonidResult => ({ ok: true, output, costUsd });

const deps = (run: ReturnType<typeof fakeRun>) => ({
  run,
  now: () => NOW,
  dashboardUrl: () => "https://june.example/dashboard",
});

beforeEach(() => clearResearchCache());

describe("endpoint readers", () => {
  it("reads YouTube search rows and drops unsafe URLs", () => {
    const rows = youtubeSearch.read(ytSearchFixture);
    expect(rows.map((r) => r.id)).toEqual(["AAAAAAAAAA1", "AAAAAAAAAA2", "AAAAAAAAAA4"]);
    expect(rows[0]).toMatchObject({
      platform: "youtube",
      title: "Introducing Notely: notes that write themselves",
      views: 1250000,
      likes: 32000,
      durationSec: 74,
      channel: "Notely",
      postedAt: "2026-10-02T15:00:00.000Z",
    });
    expect(rows[1]?.likes).toBeUndefined();
    expect(rows[1]?.postedAt).toBeUndefined();
    expect(rows.every((r) => r.url.startsWith("https://"))).toBe(true);
  });

  it("accepts other envelopes and returns nothing for garbage", () => {
    expect(youtubeSearch.read({ results: ytSearchFixture.videos })).toHaveLength(3);
    expect(youtubeSearch.read(ytSearchFixture.videos)).toHaveLength(3);
    expect(youtubeSearch.read({ nope: 1 })).toEqual([]);
    expect(youtubeSearch.read(null)).toEqual([]);
  });

  it("reads TikTok search rows with author as an object or a string", () => {
    const rows = tiktokSearch.read(tiktokFixture);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      platform: "tiktok",
      channel: "creator_a",
      views: 3100000,
      likes: 210000,
      durationSec: 19,
    });
    expect(rows[1]?.channel).toBe("creator_b");
    expect(rows[0]?.caption).toContain("POV");
  });

  it("reads a real anyapi /twitter.search answer", () => {
    const rows = xVideoSearch.read(xSearchReal);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.platform).toBe("x");
      expect(r.url).toMatch(/^https:\/\/x\.com\/[^/]+\/status\/\d+$/);
      expect(typeof r.likes).toBe("number");
      expect(r.postedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    }
    expect(xVideoSearch.read({ found: false })).toEqual([]);
  });

  it("asks X for video posts only, under a cent", () => {
    expect(xVideoSearch.input({ query: "q" })).toEqual({
      query: "q",
      queryType: "Videos",
      max_cost_usd: 0.001,
    });
  });

  it("reads the transcript's opening segments", () => {
    const text = youtubeTranscript.readText(transcriptFixture);
    expect(text.startsWith("What if your notes wrote themselves? Meet Notely.")).toBe(true);
    expect(youtubeTranscript.readText({ text: "Only full text." })).toBe("Only full text.");
    expect(youtubeTranscript.readText(42)).toBe("");
  });

  it("extracts YouTube ids from watch, shorts and youtu.be links only", () => {
    expect(youtubeId("https://www.youtube.com/watch?v=AAAAAAAAAA1")).toBe("AAAAAAAAAA1");
    expect(youtubeId("https://youtube.com/shorts/AAAAAAAAAA2?feature=share")).toBe("AAAAAAAAAA2");
    expect(youtubeId("https://youtu.be/AAAAAAAAAA3")).toBe("AAAAAAAAAA3");
    expect(youtubeId("https://evil.example/watch?v=AAAAAAAAAA1")).toBeNull();
    expect(youtubeId("not a url")).toBeNull();
  });
});

describe("analysis", () => {
  const base: Candidate = { platform: "youtube", id: "a", title: "t", url: "https://y.example/a" };

  it("ranks recent popular videos above old ones with similar reach", () => {
    const recent = {
      ...base,
      id: "r",
      url: "https://y.example/r",
      views: 1_000_000,
      postedAt: "2026-11-01T00:00:00Z",
    };
    const old = {
      ...base,
      id: "o",
      url: "https://y.example/o",
      views: 2_000_000,
      postedAt: "2022-01-01T00:00:00Z",
    };
    expect(score(recent, NOW)).toBeGreaterThan(score(old, NOW));
    expect(rank([old, recent], NOW).map((c) => c.id)).toEqual(["r", "o"]);
  });

  it("uses likes when views are missing", () => {
    const liked = { ...base, likes: 10_000 };
    expect(score(liked, NOW)).toBeGreaterThan(score(base, NOW));
  });

  it("dedupes by id and URL and drops non-http(s) URLs", () => {
    const out = dedupe([
      base,
      { ...base, url: "https://y.example/other" },
      { ...base, id: "b" },
      { ...base, id: "c", url: "javascript:alert(1)" },
      { ...base, id: "d", url: "ftp://y.example/d" },
    ]);
    expect(out.map((c) => c.id)).toEqual(["a"]);
  });

  it("lets other platforms in before a 5th reference from one platform", () => {
    const yt = Array.from({ length: 6 }, (_, i) => ({
      ...base,
      id: `y${i}`,
      url: `https://y.example/${i}`,
    }));
    const tt: Candidate = { ...base, platform: "tiktok", id: "t", url: "https://t.example/t" };
    const picked = pickTop([...yt, tt], 6);
    expect(picked).toHaveLength(6);
    expect(picked.filter((c) => c.platform === "youtube")).toHaveLength(5);
    expect(picked.some((c) => c.platform === "tiktok")).toBe(true);
  });

  it("cleans untrusted text to one capped line", () => {
    expect(clean("a\u0000b\u200b <script>x</script>\n\n c", 100)).toBe("a b scriptx/script c");
    expect(clean("x".repeat(50), 10)).toHaveLength(10);
    expect(
      firstWords(Array.from({ length: 40 }, (_, i) => `w${i}`).join(" ")).split(" "),
    ).toHaveLength(25);
  });

  it("classifies how a hook opens", () => {
    expect(openerStyle("What if your notes wrote themselves?")).toBe("question");
    expect(openerStyle("You are using your calendar wrong.")).toBe("you");
    expect(openerStyle("Introducing Notely, the notes app.")).toBe("reveal");
    expect(openerStyle("3 tricks nobody told you.")).toBe("number");
    expect(openerStyle("I quit my job to build this.")).toBe("story");
    expect(openerStyle("Notes are broken.")).toBe("statement");
  });
});

describe("planSearches", () => {
  it("launch: two YouTube searches (topic + YC launches) and X video posts for any", () => {
    const steps = planSearches("launch", "notes app", "any");
    expect(steps.map((s) => [s.spec.endpoint, s.query])).toEqual([
      ["/free/youtube/search", "notes app launch video"],
      ["/free/youtube/search", "YC launch video"],
      ["/twitter.search", "notes app launch min_faves:50 -filter:replies"],
    ]);
  });

  it("niche on Instagram uses free short-form searches only", () => {
    const steps = planSearches("niche", "espresso", "instagram");
    expect(steps.every((s) => s.spec.provider === "sft")).toBe(true);
    expect(steps.map((s) => s.spec.endpoint)).toEqual([
      "/free/youtube/search",
      "/free/tiktok/search",
    ]);
  });

  it("skips the generic YC search when the topic is already about YC", () => {
    expect(planSearches("launch", "YC W26 startup", "youtube")).toHaveLength(1);
  });
});

describe("research()", () => {
  const happy = () =>
    fakeRun({
      "/free/youtube/search": okOut(ytSearchFixture),
      "/free/tiktok/search": okOut(tiktokFixture),
      "/twitter.search": okOut(xSearchReal, 0.0007),
      "/free/youtube/transcript": (req) =>
        String(req.input.url).endsWith("AAAAAAAAAA1")
          ? okOut(transcriptFixture)
          : { ok: false, reason: "failed", message: "404: no captions" },
    });

  it("returns ranked references, hooks, patterns and the guide under 8k", async () => {
    const run = happy();
    const out = await research(CREATOR, { kind: "launch", topic: "notes app" }, deps(run));
    expect(ResearchOutput.parse(out)).toBeTruthy();
    expect(out.needsConnect).toBeUndefined();
    expect(out.references?.length).toBeGreaterThan(0);
    expect(out.references?.length).toBeLessThanOrEqual(6);
    expect(out.references?.[0]?.ref).toBe("r1");
    const notely = out.references?.find((r) => r.url.endsWith("AAAAAAAAAA1"));
    expect(notely?.hookSource).toBe("transcript");
    expect(notely?.hook).toMatch(/^What if your notes wrote themselves\?/);
    expect(out.references?.every((r) => /^https?:\/\//.test(r.url))).toBe(true);
    expect(out.patterns?.medianDurationSec).toBeGreaterThan(0);
    expect(out.patterns?.openers[0]?.style).toBeDefined();
    expect(out.guide).toContain("hook → problem → demo → proof → call to action");
    expect(out.guide).toContain("9:16");
    expect(out.costUsd).toBeCloseTo(0.0007);
    expect(JSON.stringify(out).length).toBeLessThan(8000);
    // Same transcript request goes to sft with a full watch URL.
    const tr = run.mock.calls.find(([, r]) => r.endpoint === "/free/youtube/transcript");
    expect(tr?.[1]).toMatchObject({ provider: "sft", input: { language: "en" } });
  });

  it("asks the creator to connect Monid when June can't reach it", async () => {
    const run = fakeRun({
      "/free/youtube/search": { ok: false, reason: "not_connected", message: "no Monid" },
      "/free/tiktok/search": { ok: false, reason: "not_connected", message: "no Monid" },
    });
    const out = await research(CREATOR, { kind: "niche", topic: "espresso" }, deps(run));
    expect(out).toMatchObject({ needsConnect: "monid", url: "https://june.example/dashboard" });
    expect(out.message).toMatch(/connect Monid/);
    expect(out.references).toBeUndefined();
  });

  it("turns a failing source into a warning and keeps the rest", async () => {
    const run = fakeRun({
      "/free/youtube/search": okOut(ytSearchFixture),
      "/free/tiktok/search": { ok: false, reason: "failed", message: "RATE_LIMITED Bearer abc123" },
      "/free/youtube/transcript": { ok: false, reason: "failed", message: "404" },
    });
    const out = await research(
      CREATOR,
      { kind: "niche", topic: "notes", platform: "instagram" },
      deps(run),
    );
    expect(out.references?.length).toBe(3);
    expect(out.warnings?.some((w) => w.startsWith("TikTok search failed"))).toBe(true);
    expect(out.warnings?.join(" ")).not.toContain("abc123");
    expect(out.warnings?.some((w) => w.includes("transcripts were unavailable"))).toBe(true);
  });

  it("survives a thrown Monid call", async () => {
    const run = vi.fn(async () => {
      throw new Error("boom");
    });
    const out = await research(CREATOR, { kind: "niche", topic: "notes" }, deps(run as never));
    expect(out.references).toEqual([]);
    expect(out.warnings?.length).toBeGreaterThan(0);
  });

  it("caches per (kind, topic, platform) and spends nothing on a hit", async () => {
    const run = happy();
    await research(CREATOR, { kind: "launch", topic: "Notes App" }, deps(run));
    const calls = run.mock.calls.length;
    const again = await research(CREATOR, { kind: "launch", topic: " notes   app " }, deps(run));
    expect(run.mock.calls.length).toBe(calls);
    expect(again).toMatchObject({ cached: true, costUsd: 0 });
    await research(CREATOR, { kind: "launch", topic: "notes app", platform: "youtube" }, deps(run));
    expect(run.mock.calls.length).toBeGreaterThan(calls);
    expect(cacheKey("launch", " Notes  App", "any")).toBe("launch|notes app|any");
  });

  it("stays under the size cap with huge untrusted text", async () => {
    const huge = "word ".repeat(5000);
    const rows = Array.from({ length: 20 }, (_, i) => ({
      id: `74${String(i).padStart(17, "0")}`,
      url: `https://www.tiktok.com/@c/video/${i}`,
      author: { handle: "c".repeat(500) },
      text: huge,
      views: 1000 * (i + 1),
      durationSeconds: 20,
    }));
    const run = fakeRun({
      "/free/youtube/search": okOut({
        videos: rows.map((r, i) => ({
          ...r,
          id: `BBBBBBBBBB${i % 10}`,
          url: `https://www.youtube.com/watch?v=BBBBBBBBB${String(i).padStart(2, "0")}`,
          title: huge,
        })),
      }),
      "/free/tiktok/search": okOut({ videos: rows }),
      "/free/youtube/transcript": okOut({ text: huge }),
    });
    const out = await research(CREATOR, { kind: "niche", topic: "notes" }, deps(run));
    expect(JSON.stringify(out).length).toBeLessThanOrEqual(MAX_RESULT_CHARS);
    expect(ResearchOutput.parse(out)).toBeTruthy();
  });

  it("rejects bad input", async () => {
    await expect(
      research(CREATOR, { kind: "launch", topic: "x".repeat(121) }, deps(happy())),
    ).rejects.toThrow();
    await expect(research(CREATOR, { kind: "reel", topic: "x" }, deps(happy()))).rejects.toThrow();
  });
});
