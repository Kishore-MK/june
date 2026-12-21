/**
 * Realistic june_show calls for the visual harness: the tool input the model sends and the result
 * (with CardMeta in `_meta`) the server returns. The OpenUI comes from the same draftsToOpenUI the
 * server uses, so the harness renders exactly what Claude would get.
 */
import { draftsToOpenUI } from "@/card/openui-lang";
import type { CardMeta, DraftInput, ProfileDraft, ReelPlan, ShowInput } from "@/core/contracts";

export type Scenario =
  | "rule"
  | "norule"
  | "long"
  | "loading"
  | "waiting"
  | "error"
  | "reel"
  | "reeldone"
  | "profile"
  | "xonly";

const creator = { x: "mayabrews", instagram: "maya.brews" };

const drafts: DraftInput[] = [
  {
    xText:
      "Poured my first clean rosetta this morning after 41 failed attempts. The trick nobody tells you: stop pouring higher, start pouring slower. What took you embarrassingly long to learn?",
    igCaption:
      "Attempt #42 ☕🌿\n\nAfter weeks of blobs and sad hearts, the rosetta finally showed up.\n\nWhat changed:\n1. Slower pour, not higher\n2. Milk at 60°C, never hotter\n3. Wiggle from the wrist, not the arm\n\nSave this for your next morning cup and tell me your attempt count 👇\n\n#homecafe #latteart #coffeetime #morningritual",
    trend: "#homecafe",
    why: "Your 'failed attempts' posts get 2.3× your usual replies on X.",
    score: 9,
  },
  {
    xText:
      "Unpopular opinion: a $2 jar of cinnamon does more for your latte than any $8 syrup. Fight me in the replies.",
    igCaption:
      "The $2 upgrade your latte is missing ✨\n\nA pinch of cinnamon on the foam. That's it.\n\n#coffeehacks #homecafe",
    trend: "pumpkin spice backlash",
    why: "Spicy takes on seasonal drinks are trending in coffee circles this week.",
    score: 7,
  },
  {
    xText:
      "Buying an espresso machine? Spend on the grinder first. A great grinder with a cheap machine beats the reverse every time.",
    igCaption:
      "Grinder > machine. Every time. 🫘\n\nIf you only upgrade one thing this year, make it the grinder.\n\n#espresso #coffeegear",
    trend: "evergreen",
    why: "Gear advice is your most-saved post type on Instagram.",
    score: 6,
  },
];

/** A Reel plan with A-roll, Film/AI B-roll, audio and a reference (june_research). */
export const reelPlan: ReelPlan = {
  hook: "41 failed pours. Then this happened.",
  aroll: [
    { line: "I failed this pour 41 times.", seconds: 3 },
    { line: "The fix wasn't height. It was speed.", seconds: 4 },
    { line: "Pour slower and wiggle from the wrist.", seconds: 4 },
  ],
  broll: [
    {
      shot: "My blob attempts, quick cuts",
      seconds: 3,
      source: "film",
      onScreenText: "Attempt #1-41",
    },
    {
      shot: "Milk folding into espresso, slow motion",
      seconds: 5,
      source: "ai",
      prompt:
        "Macro slow motion of steamed milk folding into dark espresso in a white ceramic cup, soft morning window light, shallow depth of field, vertical 9:16",
      onScreenText: "Slower, not higher",
    },
    {
      shot: "A clean rosetta forming",
      seconds: 4,
      source: "ai",
      prompt:
        "Top-down shot of a rosetta latte art pattern forming on crema, steady camera, warm tones, vertical 9:16",
    },
  ],
  caption:
    "Attempt #42.\n\nWhat changed:\n1. Slower pour, not higher\n2. Milk at 60°C, never hotter\n3. Wiggle from the wrist\n\nSave this for your next morning cup and tell me your attempt count.\n\n#homecafe #latteart #coffeetime #morningritual",
  audio: "Soft lo-fi beat, trending on home cafe Reels",
  references: [
    {
      title: "Latte art in 30 days (2.1M views)",
      url: "https://www.instagram.com/reel/C0ffee",
      why: "Same fail-then-win arc",
    },
  ],
};

export const REEL_VIDEO_URL = "https://cdn.higgsfield.ai/harness/rosetta.mp4";

const longDrafts: DraftInput[] = [
  {
    xText:
      "I tested 14 oat milks so you don't have to and honestly the results surprised me: the cheapest one steamed the best, the fanciest one split every single time, and the barista editions are mostly marketing. Full ranking with photos is in my highlights, which one is yours?",
    igCaption: `${"I tested 14 oat milks so you don't have to. ".repeat(6)}\n\n#oatmilk #homecafe #latteart #coffeetesting #baristalife #plantbased`,
    trend: "#oatmilkgate #coffeetesting #baristalife #homecafe2026",
    why: "Long-form ranking posts get 3× your saves, but keep the hook in the first line so the preview reads well on mobile.",
    score: 8,
  },
  drafts[1] as DraftInput,
];

export const ruleProposal: NonNullable<ShowInput["ruleProposal"]> = {
  observationKey: "x:ends_with_question",
  text: "End X posts with a question: 2.1× your usual replies over your last 5 posts.",
};

const ids = [
  "3f6c2b1e-8a4d-4e7b-9c1f-2d5e6a7b8c90",
  "7a1d9e44-2b6c-4f3a-8e5d-1c2b3a4d5e6f",
  "c0ffee00-1234-4abc-9def-0123456789ab",
];

const reelDrafts: DraftInput[] = drafts.map((d, i) => (i === 0 ? { ...d, reel: reelPlan } : d));

/** What Claude filled from the creator's posts (first visit, profile not yet confirmed). */
export const profileDraft: ProfileDraft = {
  topics: "Home espresso, latte art and cafe reviews",
  audience: "People getting into coffee at home",
  goal: "grow",
  cadence: { x: 7, instagram: 3 },
  tone: ["warm", "funny"],
  mainPlatform: "instagram",
  evidence: {
    topics: "14 of your last 20 posts are about espresso or latte art",
    cadence: "About 6 posts a week on X and 3 Reels lately",
    tone: "Your top posts are playful and personal",
    mainPlatform: "Your Reels get 4x the replies of your X posts",
  },
};

export function showInput(scenario: Scenario): ShowInput {
  if (scenario === "profile") return { profile: profileDraft };
  const reel = scenario === "reel" || scenario === "reeldone";
  const list = scenario === "long" ? longDrafts : reel ? reelDrafts : drafts;
  if (scenario === "xonly") {
    // A creator with only an X handle: ideas carry xText alone.
    return { drafts: list.map(({ igCaption: _ig, reel: _reel, ...d }) => d) };
  }
  return {
    drafts: list,
    ...(scenario === "norule" ? {} : { ruleProposal }),
  };
}

export function cardMeta(scenario: Scenario): CardMeta {
  const input = showInput(scenario);
  const withIds = (input.drafts ?? []).map((d, i) => ({
    ...d,
    id: ids[i] ?? crypto.randomUUID(),
    status: "shown" as const,
    ...(scenario === "reeldone" && i === 0 ? { videoUrl: REEL_VIDEO_URL } : {}),
  }));
  const meta = {
    drafts: withIds,
    ruleProposal: input.ruleProposal,
    creator: scenario === "xonly" ? { ...creator, instagram: null } : creator,
    ...(input.profile ? { profile: input.profile } : {}),
  };
  return { ...meta, openui: draftsToOpenUI(meta) };
}

/** The june_show result as the server returns it: one-line text, small structuredContent, CardMeta in _meta. */
export function showResult(scenario: Scenario) {
  if (scenario === "error") {
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: "june_show needs 1-3 drafts. Call june_today first, then pass its ideas as drafts.",
        },
      ],
    };
  }
  const meta = cardMeta(scenario);
  return {
    content: [
      {
        type: "text" as const,
        text: meta.drafts.length
          ? `Showing ${meta.drafts.length} ideas in the June card.`
          : "Showing the June card.",
      },
    ],
    structuredContent: {
      draftIds: meta.drafts.map((d) => d.id),
      usedCustomLayout: false,
      layoutErrors: [],
    },
    _meta: { ...meta, ui: { resourceUri: "ui://june/card.html" } },
  };
}
