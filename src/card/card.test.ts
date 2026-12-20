import { describe, expect, it } from "vitest";
import {
  type CardContent,
  cardResourceMeta,
  cardToolMeta,
  claudeSandboxDomain,
  draftsToOpenUI,
  parseOpenUI,
  registerCardResource,
  uiGuide,
  validateOpenUI,
} from "@/card";
import { PREVIEW_SUBTITLE, PREVIEW_TITLE } from "@/card/openui-lang";
import { CARD_RESOURCE_URI } from "@/core/contracts";

const ids = [
  "0b6f0d1e-3b8a-4c43-9d5e-6a1f7c2b9e01",
  "6c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e02",
  "f3e2d1c0-b9a8-4776-9554-433221100f03",
];

const tricky = [
  'She said "no".\nThen \\ left.',
  "Code: ```js``` // not a comment # not a comment either",
  "emoji ☕️🔥 · accents é ü · line\u2028sep · tab\there",
];

function drafts(n: number): CardContent["drafts"] {
  return ids.slice(0, n).map((id, i) => ({
    id,
    xText: tricky[i] ?? "x",
    igCaption: `Caption ${i + 1}\n\n#homecafe #coffee`,
    trend: i === 2 ? "evergreen" : "#homecafe",
    why: "Your opinion posts get 2.1x replies",
    score: 9 - i,
    status: "shown" as const,
  }));
}

const creator = { x: "kishore_mk", instagram: "kishore.mk" };
const rule = { observationKey: "x:ends_with_question", text: "End X posts with a question" };

function postCards(code: string) {
  const root = parseOpenUI(code).root;
  const children = (root?.props.children ?? []) as {
    typeName: string;
    props: Record<string, unknown>;
  }[];
  return children.filter((c) => c.typeName === "PostCard").map((c) => c.props);
}

describe("draftsToOpenUI", () => {
  for (const n of [1, 2, 3]) {
    for (const withRule of [false, true]) {
      it(`parses with zero errors: ${n} draft(s), ${withRule ? "with" : "without"} a rule`, () => {
        const code = draftsToOpenUI({
          drafts: drafts(n),
          ruleProposal: withRule ? rule : undefined,
          creator,
        });
        const result = parseOpenUI(code);
        expect(result.meta.errors).toEqual([]);
        expect(result.meta.unresolved).toEqual([]);
        expect(result.meta.orphaned).toEqual([]);
        expect(result.meta.incomplete).toBe(false);
        expect(result.root?.typeName).toBe("Stack");
        expect(validateOpenUI(code)).toEqual({ ok: true });

        const children = (result.root?.props.children ?? []) as { typeName: string }[];
        const types = children.map((c) => c.typeName);
        expect(types).toEqual([
          "CardHeader",
          ...(withRule ? ["RuleProposal"] : []),
          ...Array(n).fill("PostCard"),
        ]);
      });
    }
  }

  it("round-trips post text exactly, including quotes, newlines, backticks, # and //", () => {
    const input = drafts(3);
    const cards = postCards(draftsToOpenUI({ drafts: input, creator }));
    expect(cards).toEqual(
      input.map(({ id, xText, igCaption, trend, why, score }) => ({
        draftId: id,
        xText,
        igCaption,
        trend,
        why,
        score,
      })),
    );
  });

  it("is deterministic", () => {
    const meta = { drafts: drafts(3), ruleProposal: rule, creator };
    expect(draftsToOpenUI(meta)).toBe(draftsToOpenUI(meta));
  });

  it("skips killed drafts, caps at 3 ideas and clamps scores", () => {
    const [first] = drafts(1);
    if (!first) throw new Error("fixture");
    const many: CardContent["drafts"] = [...drafts(3), { ...first, id: "extra" }];
    const withKilled = many.map((d, i) => (i === 0 ? { ...d, status: "killed" as const } : d));
    const cards = postCards(draftsToOpenUI({ drafts: [{ ...first, score: 42 }] }));
    expect(cards[0]?.score).toBe(10);
    const ids3 = postCards(draftsToOpenUI({ drafts: withKilled })).map((c) => c.draftId);
    expect(ids3).toEqual([ids[1], ids[2], "extra"]);
  });

  it("shows an empty state when every idea was killed", () => {
    const code = draftsToOpenUI({
      drafts: drafts(1).map((d) => ({ ...d, status: "killed" as const })),
    });
    expect(validateOpenUI(code)).toEqual({ ok: true });
    expect(code).toContain('CardHeader("Hey there 👋", "All caught up for today")');
  });

  it("says June is still writing in the streaming preview", () => {
    const code = draftsToOpenUI({ drafts: drafts(1), creator, preview: true });
    expect(code).toContain(`CardHeader("${PREVIEW_TITLE}", "${PREVIEW_SUBTITLE}")`);
    expect(validateOpenUI(code)).toEqual({ ok: true });
  });

  it("greets the creator by handle and says how many posts are ready", () => {
    expect(draftsToOpenUI({ drafts: drafts(3), creator })).toContain(
      'CardHeader("Hey @kishore_mk 👋", "3 posts ready for today")',
    );
    expect(
      draftsToOpenUI({ drafts: drafts(1), creator: { x: null, instagram: "june.ig" } }),
    ).toContain('CardHeader("Hey @june.ig 👋", "1 post ready for today")');
  });
});

describe("validateOpenUI", () => {
  const ok = draftsToOpenUI({ drafts: drafts(2), ruleProposal: rule, creator });

  it("accepts valid code, including the prompt's examples", () => {
    expect(validateOpenUI(ok)).toEqual({ ok: true });
    const examples = uiGuide()
      .split("## Examples")[1]
      ?.split("## Important Rules")[0]
      ?.split(/\n(?=Default card:|Week plan:)/)
      .map((s) => s.replace(/^[A-Za-z ]+:\n/, "").trim())
      .filter(Boolean);
    expect(examples?.length).toBe(2);
    for (const ex of examples ?? []) expect(validateOpenUI(ex)).toEqual({ ok: true });
  });

  const bad: [string, string, RegExp][] = [
    ["empty input", "   ", /empty/i],
    ["an unknown component", 'root = Stack([x])\nx = Carousel("a")', /Carousel/],
    [
      "a missing required arg",
      'root = Stack([c])\nc = PostCard("1", "only x text")',
      /igCaption|required/i,
    ],
    ["an undefined name", 'root = Stack([header, nope])\nheader = CardHeader("Hi")', /nope/],
    ["a wrong type", 'root = Stack([s])\ns = ScoreBadge("high")', /score|number|type/i],
    ["an unclosed bracket", 'root = Stack([CardHeader("Hi"', /cut off|closed/i],
    ["a non-Stack root", 'root = CardHeader("Hi")', /Stack/],
    ["prose instead of code", "Here are your ideas for today!", /root|Stack|parse/i],
  ];
  for (const [what, code, pattern] of bad) {
    it(`rejects ${what} with a readable error`, () => {
      const result = validateOpenUI(code);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.length).toBeLessThanOrEqual(5);
      expect(result.errors.join("\n")).toMatch(pattern);
    });
  }

  it("caps errors at 5 for ShowOutput.layoutErrors", () => {
    const code = [
      "root = Stack([a, b, c, d, e, f, g])",
      ..."abcdefg".split("").map((n) => `${n} = Nope${n}("x")`),
    ].join("\n");
    const result = validateOpenUI(code);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toHaveLength(5);
  });
});

describe("uiGuide", () => {
  it("returns the generated OpenUI prompt for June's library, within the 8k tool-result budget", () => {
    const prompt = uiGuide();
    expect(prompt).toContain("PostCard(draftId: string, xText: string");
    expect(prompt).toContain("@PostOnX(");
    expect(prompt.length).toBeLessThan(8000);
  });
});

describe("card _meta", () => {
  it("computes Claude's sandbox domain like the docs example", () => {
    // https://claude.com/docs/connectors/building/mcp-apps/getting-started#set-ui-domain-for-claude
    expect(claudeSandboxDomain("https://example.com/mcp")).toBe(
      "c3d80a4ed901ee05b21755a88273b4a4.claudemcpcontent.com",
    );
    // printf %s https://june.kishrex.com/mcp | shasum -a 256 | cut -c1-32
    expect(cardResourceMeta("https://june.kishrex.com/mcp").ui.domain).toBe(
      "5e81d2a28f234d83a6c960941278bba4.claudemcpcontent.com",
    );
  });

  it("links tools to the card resource", () => {
    expect(cardToolMeta()).toEqual({
      ui: { resourceUri: CARD_RESOURCE_URI },
      "ui/resourceUri": CARD_RESOURCE_URI,
    });
  });

  it("keeps the resource CSP minimal", () => {
    const { ui } = cardResourceMeta(null);
    expect(ui.domain).toBeUndefined();
    expect(ui.csp).toEqual({ resourceDomains: ["https://assets.claude.ai"] });
    expect(ui).not.toHaveProperty("csp.connectDomains");
    expect(ui.availableDisplayModes).toEqual(["inline", "fullscreen"]);
  });

  it("registers ui://june/card.html as text/html;profile=mcp-app", async () => {
    const calls: unknown[][] = [];
    const server = {
      registerResource: (...args: unknown[]) => {
        calls.push(args);
        return {} as never;
      },
    };
    registerCardResource(server as never);
    expect(calls).toHaveLength(1);
    const [name, uri, config, read] = calls[0] as [
      string,
      string,
      { mimeType: string },
      (u: URL, extra: unknown) => Promise<{ contents: Record<string, unknown>[] }>,
    ];
    expect(name).toBe("June card");
    expect(uri).toBe(CARD_RESOURCE_URI);
    expect(config.mimeType).toBe("text/html;profile=mcp-app");
    const { contents } = await read(new URL(CARD_RESOURCE_URI), {});
    expect(contents[0]?.uri).toBe(CARD_RESOURCE_URI);
    expect(contents[0]?.mimeType).toBe("text/html;profile=mcp-app");
    expect(String(contents[0]?.text)).toMatch(/^<!doctype html>/i);
    expect(contents[0]?._meta).toHaveProperty("ui.prefersBorder", false);
  });
});
