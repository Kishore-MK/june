/**
 * Realistic june_show calls for the visual harness: the tool input the model sends and the result
 * (with CardMeta in `_meta`) the server returns. The OpenUI comes from the same draftsToOpenUI the
 * server uses, so the harness renders exactly what Claude would get.
 */
import { draftsToOpenUI } from "@/card/openui-lang";
import type { CardMeta, DraftInput, ShowInput } from "@/core/contracts";

export type Scenario = "rule" | "norule" | "long" | "loading" | "waiting" | "error";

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

export function showInput(scenario: Scenario): ShowInput {
  const list = scenario === "long" ? longDrafts : drafts;
  return {
    drafts: list,
    ...(scenario === "norule" ? {} : { ruleProposal }),
  };
}

export function cardMeta(scenario: Scenario): CardMeta {
  const input = showInput(scenario);
  const withIds = input.drafts.map((d, i) => ({
    ...d,
    id: ids[i] ?? crypto.randomUUID(),
    status: "shown" as const,
  }));
  const meta = { drafts: withIds, ruleProposal: input.ruleProposal, creator };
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
      { type: "text" as const, text: `Showing ${meta.drafts.length} ideas in the June card.` },
    ],
    structuredContent: {
      draftIds: meta.drafts.map((d) => d.id),
      usedCustomLayout: false,
      layoutErrors: [],
    },
    _meta: { ...meta, ui: { resourceUri: "ui://june/card.html" } },
  };
}
