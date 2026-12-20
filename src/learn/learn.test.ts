import { describe, expect, it } from "vitest";
import { Observation, PostSummary } from "@/core/contracts";
import { dayAt, makePost, QUESTIONS, questionWinsFixture, STATEMENTS } from "./__fixtures__/posts";
import { FEATURES, type FeatureCtx, hourIn, ridesTrend } from "./features";
import {
  engagement,
  findObservation,
  lift,
  matchDrafts,
  median,
  medianEngagement,
  observationCandidates,
  recentSummaries,
  summarize,
  textSimilarity,
} from "./index";
import { visibleLength } from "./text";

const ctx: FeatureCtx = { trendTopics: [], timeZone: "UTC" };
const feature = (id: string) => {
  const f = FEATURES.find((x) => x.id === id);
  if (!f) throw new Error(`no feature ${id}`);
  return f;
};
const has = (id: string, text: string, over: Parameters<typeof makePost>[0] = {}) =>
  feature(id).test(makePost({ text, ...over }), ctx);

describe("fixtures", () => {
  it("keeps statements and questions mid-length so only the question feature differs", () => {
    for (const t of [...STATEMENTS, ...QUESTIONS]) {
      expect(visibleLength(t)).toBeGreaterThanOrEqual(100);
      expect(visibleLength(t)).toBeLessThanOrEqual(200);
    }
  });
});

describe("engagement and medians", () => {
  it("weights comments 2x and shares 3x, ignoring views", () => {
    expect(engagement({ likes: 10, comments: 2, shares: 1, views: 9999 })).toBe(17);
  });

  it("computes odd and even medians", () => {
    expect(median([])).toBe(0);
    expect(median([5])).toBe(5);
    expect(median([9, 1, 5])).toBe(5);
    expect(median([1, 2, 3, 10])).toBe(2.5);
  });

  it("leaves reposts and replies out of the median", () => {
    const posts = [
      makePost({ likes: 10 }),
      makePost({ likes: 20 }),
      makePost({ likes: 30 }),
      makePost({ likes: 5000, kind: "repost" }),
      makePost({ likes: 0, kind: "reply" }),
    ];
    expect(medianEngagement(posts)).toBe(20);
  });
});

describe("summarize", () => {
  const posts = [
    makePost({ id: "old", likes: 50, postedAt: dayAt(1) }),
    makePost({ id: "new", likes: 100, postedAt: dayAt(3), text: `${"x".repeat(300)} end` }),
    makePost({ id: "mid", likes: 25, postedAt: dayAt(2) }),
    makePost({ id: "rt", likes: 999, postedAt: dayAt(4), kind: "repost" }),
  ];

  it("returns the newest posts first with vsMedian and text capped at 220", () => {
    const out = summarize(posts, 50, 2);
    expect(out.map((p) => p.id)).toEqual(["new", "mid"]);
    expect(out[0]?.vsMedian).toBe(2);
    expect(out[1]?.vsMedian).toBe(0.5);
    expect(out[0]?.text.length).toBeLessThanOrEqual(220);
    expect(out[0]?.text.endsWith("…")).toBe(true);
    for (const s of out) expect(() => PostSummary.parse(s)).not.toThrow();
  });

  it("treats a zero median as 1 so vsMedian stays finite", () => {
    expect(summarize(posts, 0, 1)[0]?.vsMedian).toBe(100);
  });

  it("does not split surrogate pairs when trimming", () => {
    const emojiText = "🚀".repeat(200);
    const [s] = summarize([makePost({ text: emojiText })], 1, 1);
    expect(s?.text.length).toBeLessThanOrEqual(220);
    expect(s?.text).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
  });

  it("balances platforms and compares each post to its own platform median", () => {
    const xs = [1, 2, 3, 4, 5, 6].map((d) =>
      makePost({ platform: "x", likes: 10 * d, postedAt: dayAt(10 + d) }),
    );
    const igs = [1, 2].map((d) =>
      makePost({ platform: "instagram", likes: 1000 * d, postedAt: dayAt(d) }),
    );
    const out = recentSummaries([...xs, ...igs], 4);
    expect(out).toHaveLength(4);
    expect(out.filter((p) => p.platform === "instagram")).toHaveLength(2);
    // Instagram median is 1500; the 2000-like post is 1.33× its own median, not ~57× X's.
    expect(out.find((p) => p.metrics.likes === 2000)?.vsMedian).toBe(1.33);
    // Newest first overall.
    const times = out.map((p) => Date.parse(p.postedAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });
});

describe("feature extractors", () => {
  it("ends_with_question ignores trailing hashtags, links and emoji", () => {
    expect(has("ends_with_question", "Would you try this?")).toBe(true);
    expect(has("ends_with_question", "Would you try this? 🤔🔥\n\n#coffee #homecafe")).toBe(true);
    expect(has("ends_with_question", 'She asked "why not?"')).toBe(true);
    expect(has("ends_with_question", "Thoughts? https://t.co/abc123")).toBe(true);
    expect(has("ends_with_question", "Is it good? Yes. It is.")).toBe(false);
  });

  it("has_number skips digits inside links and hashtags", () => {
    expect(has("has_number", "3 lessons from a year of shipping")).toBe(true);
    expect(has("has_number", "Read this https://t.co/9x8y7 #web3")).toBe(false);
  });

  it("buckets length below 100 and above 200 visible characters", () => {
    expect(has("length_short", "Short and sweet.")).toBe(true);
    expect(has("length_long", "y".repeat(201))).toBe(true);
    expect(has("length_long", `${"y".repeat(150)} https://example.com/${"z".repeat(80)}`)).toBe(
      false,
    );
  });

  it("personal_opener catches I-openers and story openers after leading emoji", () => {
    expect(has("personal_opener", "I shipped my first app today")).toBe(true);
    expect(has("personal_opener", "🚀 I'm finally launching")).toBe(true);
    expect(has("personal_opener", "Last week I broke production")).toBe(true);
    expect(has("personal_opener", "It works on my machine")).toBe(false);
    expect(has("personal_opener", "Ideas are cheap")).toBe(false);
  });

  it("list_or_breaks catches line breaks and list markers", () => {
    expect(has("list_or_breaks", "Three things:\n- one\n- two")).toBe(true);
    expect(has("list_or_breaks", "One line only.")).toBe(false);
  });

  it("emoji_2plus counts pictographs but not ©/™", () => {
    expect(has("emoji_2plus", "Big day 🎉🚀")).toBe(true);
    expect(has("emoji_2plus", "Brand™ © 2026 🎉")).toBe(false);
  });

  it("counts Instagram hashtags", () => {
    const ig = { platform: "instagram" as const };
    expect(has("hashtags_3plus", "Morning brew #coffee #latte #homecafe", ig)).toBe(true);
    expect(has("no_hashtags", "Morning brew, no tags", ig)).toBe(true);
    expect(has("no_hashtags", "Rock & roll #music", ig)).toBe(false);
  });

  it("buckets posting hours in the given time zone", () => {
    expect(hourIn("2026-12-01T03:30:00Z", "UTC")).toBe(3);
    expect(hourIn("2026-12-01T03:30:00Z", "Asia/Kolkata")).toBe(9);
    const night = makePost({ postedAt: "2026-12-01T23:30:00Z" });
    expect(feature("hour_night").test(night, ctx)).toBe(true);
    expect(feature("hour_night").test(night, { ...ctx, timeZone: "Asia/Kolkata" })).toBe(false);
    expect(feature("hour_morning").test(night, { ...ctx, timeZone: "Asia/Kolkata" })).toBe(true);
  });

  it("maps Instagram kinds", () => {
    expect(feature("kind_reel").test(makePost({ platform: "instagram", kind: "reel" }), ctx)).toBe(
      true,
    );
    expect(
      feature("kind_carousel").test(makePost({ platform: "instagram", kind: "image" }), ctx),
    ).toBe(false);
  });

  it("rides_trend matches whole phrases and compact hashtags", () => {
    expect(ridesTrend("my take on ai agents today", ["ai agents"])).toBe(true);
    expect(ridesTrend("loving #AIAgents lately", ["ai agents"])).toBe(true);
    expect(ridesTrend("chain mail", ["ai"])).toBe(false);
    expect(ridesTrend("training day", ["rain"])).toBe(false);
  });
});

describe("findObservation", () => {
  it("finds the question pattern with lift, evidence and a default rule", () => {
    const obs = findObservation(questionWinsFixture(), new Set());
    expect(obs).not.toBeNull();
    expect(() => Observation.parse(obs)).not.toThrow();
    expect(obs?.key).toBe("x:ends_with_question");
    expect(obs?.platform).toBe("x");
    expect(obs?.nWith).toBe(5);
    expect(obs?.nWithout).toBe(7);
    // median(110..150) = 130; median(35..47) = 41 → (131 / 42) ≈ 3.12
    expect(obs?.lift).toBeCloseTo(131 / 42, 2);
    expect(obs?.exampleIds).toEqual(["q4", "q3", "q2"]);
    expect(obs?.suggestedRule).toBe("End X posts with a question.");
    expect(obs?.label).toBe("X posts that end with a question");
  });

  it("is deterministic regardless of input order", () => {
    const posts = questionWinsFixture();
    const a = findObservation(posts, new Set());
    const b = findObservation([...posts].reverse(), new Set());
    expect(b).toEqual(a);
  });

  it("skips keys the creator already decided", () => {
    expect(findObservation(questionWinsFixture(), new Set(["x:ends_with_question"]))).toBeNull();
  });

  it("needs at least 3 posts on each side", () => {
    const posts = questionWinsFixture().filter((p) => !["q0", "q1", "q2"].includes(p.id));
    expect(posts.filter((p) => p.id.startsWith("q"))).toHaveLength(2);
    expect(findObservation(posts, new Set())).toBeNull();
  });

  it("phrases an underperforming feature as a don't", () => {
    const posts = questionWinsFixture().map((p) =>
      p.id.startsWith("q")
        ? { ...p, metrics: { ...p.metrics, likes: 10 } }
        : { ...p, metrics: { ...p.metrics, likes: 90 } },
    );
    const obs = findObservation(posts, new Set());
    expect(obs?.key).toBe("x:ends_with_question");
    expect(obs?.lift).toBeLessThanOrEqual(0.67);
    expect(obs?.suggestedRule).toBe("Don't end X posts with a question.");
  });

  it("ignores lifts between the thresholds", () => {
    const posts = questionWinsFixture().map((p) => ({
      ...p,
      metrics: { ...p.metrics, likes: p.id.startsWith("q") ? 55 : 40 },
    }));
    expect(lift([55], [40])).toBeLessThan(1.5);
    expect(findObservation(posts, new Set())).toBeNull();
  });

  it("ignores reposts and replies", () => {
    const posts = [
      ...questionWinsFixture().filter((p) => !p.id.startsWith("q")),
      ...QUESTIONS.slice(0, 5).map((text) => makePost({ text, likes: 900, kind: "reply" })),
    ];
    expect(findObservation(posts, new Set())).toBeNull();
  });

  it("ranks by lift weighted by evidence", () => {
    // Questions: lift ≈ 3.9 but only 3 posts with it (score ≈ 3.9 × 3 ≈ 11.7).
    // Line breaks: lift ≈ 2.9 with 6 vs 6 posts (score ≈ 2.9 × 6 ≈ 17.6) → wins.
    const posts = [
      ...QUESTIONS.slice(0, 3).map((text, i) =>
        makePost({ id: `a${i}`, text: `Quick one.\n${text}`, likes: 120 }),
      ),
      ...STATEMENTS.slice(0, 3).map((text, i) =>
        makePost({ id: `b${i}`, text: `${text}\nThat is all.`, likes: 60 }),
      ),
      ...STATEMENTS.slice(2, 8).map((text, i) => makePost({ id: `c${i}`, text, likes: 30 })),
    ];
    const all = observationCandidates(posts, new Set());
    const question = all.find((c) => c.key === "x:ends_with_question");
    expect(question?.lift).toBeGreaterThan(all[0]?.lift ?? 0);
    expect(all[0]?.key).toBe("x:list_or_breaks");
    expect(all[0]?.score).toBeGreaterThan(question?.score ?? 0);
  });

  it("uses trend topics when given", () => {
    const posts = [
      ...STATEMENTS.slice(0, 4).map((t) => makePost({ text: `${t} #aiagents`, likes: 200 })),
      ...STATEMENTS.slice(4, 8).map((t) => makePost({ text: t, likes: 20 })),
    ];
    expect(findObservation(posts, new Set())).toBeNull();
    const obs = findObservation(posts, new Set(), { trendTopics: ["AI agents"] });
    expect(obs?.key).toBe("x:rides_trend");
  });

  it("returns null for too few posts", () => {
    expect(findObservation(questionWinsFixture().slice(0, 5), new Set())).toBeNull();
    expect(findObservation([], new Set())).toBeNull();
  });
});

describe("matchDrafts", () => {
  const draft = {
    id: "d1",
    xText:
      "Shipping small things often beats shipping one big thing rarely. What did you ship today?",
    igCaption:
      "Small ships, every day ☕️\n\nWhat did you ship today? Tell me below.\n\n#buildinpublic #indiehacker",
    createdAt: dayAt(5, 8),
  };

  it("matches an exact repost of the X text", () => {
    const p = makePost({ id: "x1", text: draft.xText, postedAt: dayAt(5, 9) });
    expect(matchDrafts([draft], [p])).toEqual([
      { draftId: "d1", platform: "x", postId: "x1", similarity: 1 },
    ]);
  });

  it("matches small edits, links and different hashtags", () => {
    const edited = makePost({
      id: "x2",
      text: "Shipping small things often beats shipping one big thing rarely! What did you ship today? https://t.co/abc",
      postedAt: dayAt(5, 9),
    });
    const ig = makePost({
      platform: "instagram",
      id: "ig1",
      text: "Small ships, every day ☕️\n\nWhat did you ship today? Tell me below.\n\n#coffee #makers #shipit #dev",
      postedAt: dayAt(5, 10),
    });
    const out = matchDrafts([draft], [edited, ig]);
    expect(out).toHaveLength(1);
    expect(out[0]?.similarity).toBeGreaterThanOrEqual(0.8);
  });

  it("matches an IG caption against an Instagram post", () => {
    const ig = makePost({
      platform: "instagram",
      id: "ig1",
      text: "Small ships, every day ☕️ What did you ship today? Tell me below. #coffee",
      postedAt: dayAt(5, 10),
    });
    expect(matchDrafts([draft], [ig])[0]).toMatchObject({ platform: "instagram", postId: "ig1" });
  });

  it("does not match unrelated or rewritten posts", () => {
    const other = makePost({
      id: "x3",
      text: "Big launches are fun but small steady improvements win in the long run for most teams.",
      postedAt: dayAt(5, 9),
    });
    expect(textSimilarity(draft.xText, other.text)).toBeLessThan(0.8);
    expect(matchDrafts([draft], [other])).toEqual([]);
  });

  it("ignores posts published before the draft was shown", () => {
    const early = makePost({ id: "x0", text: draft.xText, postedAt: dayAt(4) });
    expect(matchDrafts([draft], [early])).toEqual([]);
  });

  it("never matches tiny texts", () => {
    const d = { id: "d2", xText: "gm", igCaption: "gm ☀️" };
    expect(matchDrafts([d], [makePost({ text: "gm" })])).toEqual([]);
  });

  it("uses each draft and each post at most once, best first", () => {
    const d2 = { ...draft, id: "d2", xText: `${draft.xText} Seriously.` };
    const p = makePost({ id: "x1", text: draft.xText, postedAt: dayAt(5, 9) });
    const out = matchDrafts([d2, draft], [p]);
    expect(out).toHaveLength(1);
    expect(out[0]?.draftId).toBe("d1");
  });
});
