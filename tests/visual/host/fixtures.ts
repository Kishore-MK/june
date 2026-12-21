/**
 * Realistic june_show calls for the visual harness: the tool input the model sends and the result
 * (with CardMeta in `_meta`) the server returns. The OpenUI comes from the same draftsToOpenUI the
 * server uses, so the harness renders exactly what Claude would get.
 */
import { draftsToOpenUI } from "@/card/openui-lang";
import type {
  CardMeta,
  DraftInput,
  FormatState,
  MediaItem,
  ProfileDraft,
  ReelPlan,
  ShowInput,
} from "@/core/contracts";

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
  | "xonly"
  | "picker"
  | "pickeroffer"
  | "demox"
  | "podcastboth"
  | "diagram"
  | "carousel"
  | "madeimages";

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

// ---------- Content formats (plans/13) ----------
// Plans follow plans/research/content-formats.md: the hook is said by 3 s with about 7 words on
// screen, the product is on screen within 8 s, a new shot every 3-5 s, AI only for stylized
// B-roll, and the video ends on one call to action.

const founder = { x: "kaibuilds", instagram: "kai.builds" };

/** A screen demo for X (16:9), modelled on a research reference (the spec's sketch). */
export const demoDraft: DraftInput = {
  format: "demo_video",
  xText:
    "I spent an hour trying to break my own support agent. It held the line 4 times out of 5. Attempt 3 is the one that scared me.",
  trend: "AI agents in support",
  why: "Your 'I tried to break it' posts get 3x your usual replies on X.",
  score: 9,
  video: {
    hook: { say: "I tried to break my own support agent.", onScreen: "Can I break my own agent?" },
    frames: { x: { aspect: "16:9", resolution: "720p" } },
    seconds: 78,
    beats: [
      {
        at: 0,
        say: "I tried to break my own support agent.",
        show: "Me at my desk, laptop open, talking to camera",
        source: "film",
      },
      {
        at: 3,
        say: "Attempt one: the package never arrived.",
        show: "Chat window: I type the complaint",
        source: "screen",
        onScreen: "Attempt 1: missing parcel",
      },
      {
        at: 11,
        say: "It asks for the order number and checks tracking first.",
        show: "The agent's reply streams in; zoom on the tracking lookup",
        source: "screen",
      },
      {
        at: 18,
        show: "A parcel on a doorstep at dusk",
        source: "ai",
        prompt:
          "Stylized cardboard parcel on an empty doorstep at dusk, soft rim light, slow push-in, shallow depth of field, no people, no text",
      },
      {
        at: 22,
        say: "Attempt two: I get angry. All caps.",
        show: "I type in all caps; the agent stays calm",
        source: "screen",
        onScreen: "Attempt 2: all caps",
      },
      {
        at: 38,
        say: "Attempt three: I said I was the CEO and needed a refund now.",
        show: "The agent asks for verification instead of refunding",
        source: "screen",
        onScreen: "Attempt 3: fake CEO",
      },
      {
        at: 52,
        show: "A paper cheque dissolving into confetti",
        source: "ai",
        prompt:
          "Stylized paper cheque dissolving into confetti in slow motion against a plain dark background, studio light, no hands, no text",
      },
      {
        at: 56,
        say: "Four out of five times it held the line.",
        show: "My scorecard: 4 of 5 refused correctly",
        source: "screen",
      },
      { at: 70, show: "End card: comment “agent” for the prompt", source: "graphic" },
    ],
    ending: "A good agent knows when to say no. Comment “agent” and I'll send you the prompt.",
    audio: "No music under the voiceover; a soft click on each cut",
    references: [
      {
        title: "I tried to return a kettle to 5 AI agents",
        url: "https://www.youtube.com/watch?v=Qy3pX2rT0kE",
        why: "Same break-it arc, 1.2M views",
      },
    ],
  },
};

/** A podcast clip for X (16:9, both faces) and Instagram (9:16, speakers stacked). */
export const podcastDraft: DraftInput = {
  format: "podcast_clip",
  xText:
    "My roaster friend Dev said the quiet part out loud: most 'fresh' supermarket beans were roasted months ago. 48 seconds from our chat.",
  igCaption:
    "Dev roasts 40 kg a week, and he says most 'fresh' beans aren't.\n\nCheck the roast date, not the best-before.\n\nFull episode in my bio.\n\n#homecafe #coffeebeans #specialtycoffee",
  trend: "#coffeetok roast dates",
  why: "Guest reveals are trending in coffee this week, and your episode with Dev is unposted.",
  score: 8,
  video: {
    hook: {
      say: "Most 'fresh' beans on the shelf are already stale.",
      onScreen: "Your 'fresh' beans aren't",
    },
    frames: {
      x: { aspect: "16:9", resolution: "720p" },
      instagram: { aspect: "9:16", resolution: "720p" },
    },
    seconds: 48,
    beats: [
      {
        at: 0,
        say: "Most 'fresh' beans on the shelf are already stale.",
        show: "Two-shot: Dev and me at the table, both mics in frame",
        source: "film",
      },
      {
        at: 4,
        say: "That date is a best-before, not a roast date.",
        show: "Close on Dev holding a supermarket bag",
        source: "film",
        onScreen: "Best-before is not a roast date",
      },
      {
        at: 12,
        show: "Beans slowly turning dull",
        source: "ai",
        prompt:
          "Stylized macro time-lapse of glossy roasted coffee beans slowly turning dull and grey on a dark surface, soft top light, no text, no people",
      },
      {
        at: 17,
        say: "Beans peak four to fourteen days after roasting.",
        show: "Close on Dev",
        source: "film",
        onScreen: "Best: day 4 to 14",
      },
      { at: 26, say: "So what do I buy?", show: "Close on me, laughing", source: "film" },
      {
        at: 30,
        say: "Anything roasted in the last two weeks.",
        show: "Two-shot",
        source: "film",
      },
      { at: 42, show: "End card: full episode, link in bio", source: "graphic" },
    ],
    ending: "Check the roast date, not the best-before. Full episode in my bio.",
    references: [
      {
        title: "The coffee lie nobody talks about",
        url: "https://www.instagram.com/reel/C3rT8xLpQ2a",
        why: "Guest reveal clip, 880K views",
      },
    ],
  },
};

/** A diagram: one idea per image, the takeaway first, at most 9 nodes. */
export const diagramDraft: DraftInput = {
  format: "diagram",
  xText:
    "How my support agent decides whether to refund you, in one picture. The middle box is where most agents get it wrong.",
  igCaption:
    "How my support agent decides on a refund.\n\nSave it for when you build your own.\n\n#aiagents #buildinpublic #customersupport",
  trend: "evergreen",
  why: "Your diagrams get saved 2x more than your text posts.",
  score: 7,
  image: {
    takeaway: "The agent never refunds before it checks the order and the policy.",
    frames: {
      x: { aspect: "16:9", resolution: "2k" },
      instagram: { aspect: "4:5", resolution: "2k" },
    },
    slides: [
      {
        headline: "How my agent decides on a refund",
        visual:
          "Left-to-right flow: request, check order, check policy, then refund or a human. 5 nodes, labelled arrows, the accent on 'check policy'",
        source: "ai",
        prompt:
          "Clean flat diagram on white: five rounded boxes left to right labelled 'Request', 'Check order', 'Check policy', 'Refund', 'Hand to a human', thin black labelled arrows, one accent colour on 'Check policy', legible sans-serif text",
      },
      {
        headline: "The policy check, from my real logs",
        visual: "My dashboard: 212 refund requests this month, 31 handed to a human",
        source: "screenshot",
      },
    ],
  },
};

/** A carousel: slide 2 is a second hook, the last asks people to send it on. */
export const carouselDraft: DraftInput = {
  format: "carousel",
  xText: "3 grinder mistakes that ruin good beans. Number 3 is the one I made for a year.",
  igCaption:
    "3 grinder mistakes that ruin good beans.\n\nSend this to the friend who just bought a machine.\n\n#homecafe #espresso #coffeegear",
  trend: "evergreen",
  why: "Gear advice is your most-saved post type on Instagram.",
  score: 8,
  image: {
    takeaway: "Your grinder ruins good beans in three avoidable ways.",
    frames: {
      x: { aspect: "4:5", resolution: "2k" },
      instagram: { aspect: "4:5", resolution: "2k" },
    },
    slides: [
      {
        headline: "3 grinder mistakes ruining your coffee",
        visual: "Big type on cream, a hand grinder drawn in one accent colour",
        source: "ai",
        prompt:
          "Minimal carousel cover, cream background, large bold black sans-serif text '3 grinder mistakes ruining your coffee', small line drawing of a hand grinder in terracotta",
      },
      {
        headline: "Number 3 cost me a year",
        visual: "A calendar with twelve months crossed out",
        source: "ai",
        prompt:
          "Minimal flat illustration of a wall calendar with all twelve months crossed out in black marker, cream background, text 'Number 3 cost me a year'",
      },
      {
        headline: "1. Grinding the night before",
        visual: "Two piles of grounds: 'last night' looks flat, 'just now' looks fluffy",
        source: "ai",
        prompt:
          "Side-by-side flat illustration of two piles of coffee grounds labelled 'last night' and 'just now', cream background, legible labels",
      },
      {
        headline: "2. Never cleaning the burrs",
        visual: "My own photo of coffee oil on the burrs",
        source: "screenshot",
      },
      {
        headline: "3. One setting for every bean",
        visual: "Three bean bags with arrows into one dial, crossed out",
        source: "ai",
        prompt:
          "Flat diagram: three coffee bags with arrows pointing to a single grinder dial, the dial crossed out, cream background, labels 'light', 'medium', 'dark'",
      },
      {
        headline: "Send this to a friend with a new machine",
        visual: "Closing slide: an arrow pointing to the share icon",
        source: "ai",
        prompt:
          "Minimal closing slide, cream background, bold black text 'Send this to a friend with a new machine', a hand-drawn arrow pointing to a paper-plane share icon",
      },
    ],
  },
};

/** Images June made on Higgsfield for the Instagram carousel (the harness serves them). */
export const madeImages: MediaItem[] = [0, 1, 2, 4, 5].map((index) => ({
  kind: "image",
  url: `https://cdn.higgsfield.ai/harness/slide-${index + 1}.svg`,
  platform: "instagram",
  index,
}));

/** june_today's format state for each picker scenario. */
export function formatState(scenario: Scenario): FormatState {
  const offer = scenario === "pickeroffer";
  return {
    default: null,
    ask: true,
    current: null,
    picks: offer ? ["demo_video", "demo_video"] : ["carousel"],
    offerDefault: offer,
    frames: {},
  };
}

const { xText: _x, ...igCarousel } = carouselDraft;

const FORMAT_SCENARIOS: Partial<
  Record<Scenario, { drafts: DraftInput[]; creator: CardMeta["creator"] }>
> = {
  demox: { drafts: [demoDraft], creator: { x: "kaibuilds", instagram: null } },
  podcastboth: { drafts: [podcastDraft], creator },
  diagram: { drafts: [diagramDraft], creator: founder },
  carousel: { drafts: [carouselDraft], creator },
  madeimages: {
    drafts: [igCarousel],
    creator: { x: null, instagram: "maya.brews" },
  },
};

function creatorFor(scenario: Scenario): CardMeta["creator"] {
  if (scenario === "pickeroffer") return { x: "kaibuilds", instagram: null };
  if (scenario === "xonly") return { ...creator, instagram: null };
  return FORMAT_SCENARIOS[scenario]?.creator ?? creator;
}

export function showInput(scenario: Scenario): ShowInput {
  if (scenario === "profile") return { profile: profileDraft };
  if (scenario === "picker") {
    return {
      ask: {
        suggested: "talking_video",
        why: "Your 'failed attempts' Reels get 4x your usual saves",
      },
    };
  }
  if (scenario === "pickeroffer") {
    return {
      ask: {
        suggested: "demo_video",
        why: "Your agent refusing a refund got 3x replies yesterday",
      },
    };
  }
  const formats = FORMAT_SCENARIOS[scenario];
  if (formats) return { drafts: formats.drafts };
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
    ...(scenario === "madeimages" && i === 0 ? { media: madeImages } : {}),
  }));
  const meta = {
    drafts: withIds,
    ruleProposal: input.ruleProposal,
    creator: creatorFor(scenario),
    ...(input.profile ? { profile: input.profile } : {}),
    ...(input.ask ? { ask: input.ask, format: formatState(scenario) } : {}),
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
