import { Renderer } from "@openuidev/react-lang";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { draftsToOpenUI } from "@/card/openui-lang";
import { type CardView, CardViewContext, idleCardView } from "./card-context";
import { actionPlan, groupPostCards, isEvergreen, juneLibrary, scoreTone, vibe } from "./library";

const ID = "0b6f0d1e-3b8a-4c43-9d5e-6a1f7c2b9e01";
const code = draftsToOpenUI({
  drafts: [
    {
      id: ID,
      xText: "Hot take: <b>latte</b> art is overrated",
      igCaption: "Pour.\nSip.",
      trend: "#homecafe",
      why: "Debates win",
      score: 8,
    },
  ],
  ruleProposal: { observationKey: "x:q", text: "End X posts with a question" },
  creator: { x: "june", instagram: null },
});

function render(view: CardView = idleCardView, response = code) {
  return renderToStaticMarkup(
    <CardViewContext.Provider value={view}>
      <Renderer library={juneLibrary} response={response} />
    </CardViewContext.Provider>,
  );
}

describe("June component library", () => {
  it("defines the card components and actions", () => {
    expect(Object.keys(juneLibrary.components)).toEqual([
      "Stack",
      "CardHeader",
      "RuleProposal",
      "PostCard",
      "TrendChip",
      "ScoreBadge",
      "Text",
      "Button",
    ]);
    expect(Object.keys(juneLibrary.actions)).toEqual([
      "PostOnX",
      "CopyForIG",
      "Tweak",
      "KillIdea",
      "AnswerRule",
    ]);
    expect(juneLibrary.root).toBe("Stack");
  });

  it("renders the default card: greeting, rule, the idea as a post (escaped) and its actions", () => {
    const html = render({ ...idleCardView, creator: { x: "june", instagram: null } });
    expect(html).toContain("Hey @june 👋");
    expect(html).toContain('1 post <em class="jn-serif">ready</em> for today');
    expect(html).toContain("💡 June noticed");
    expect(html).toContain("End X posts with a question");
    expect(html).toContain("Hot take: &lt;b&gt;latte&lt;/b&gt; art is overrated");
    expect(html).toContain("@june");
    expect(html).toContain("· now");
    expect(html).toContain("#homecafe");
    expect(html).toContain("🔥 Hot pick");
    expect(html).toContain('aria-label="Hot pick: score 8 out of 10"');
    expect(html).toMatch(/Post on <svg/);
    expect(html).toMatch(/🌶️ Spicier[\s\S]*✂️ Shorter[\s\S]*👋 Skip/);
    expect(html).toMatch(/role="tab"[^>]*aria-label="X"/); // logo-only tab, named for screen readers
    expect(html).toMatch(/role="tab"[^>]*>.*Instagram<\/button>/);
    // The idea sits in a deck (one card: no dots or arrows).
    expect(html).toContain('aria-roledescription="carousel"');
    expect(html).not.toContain("jn-deck__nav");
    // No footer line any more.
    expect(html).not.toContain("learns what works for you");
  });

  it("shows several ideas one at a time, with dots and a count", () => {
    const three = draftsToOpenUI({
      drafts: [1, 2, 3].map((n) => ({
        id: `${n}`,
        xText: `Idea ${n}`,
        igCaption: `Caption ${n}`,
        trend: "evergreen",
        why: "",
        score: n * 3,
      })),
    });
    const html = render(idleCardView, three);
    expect(html.match(/aria-roledescription="slide"/g)).toHaveLength(3);
    expect(html).toContain("1 of 3");
    expect(html).toContain('aria-label="Next idea"');
    expect(html).toMatch(/🌱<\/span><span class="jn-chip__label">Evergreen</);
    expect(html).toContain("🌱 Worth a try");
    expect(html).toContain("✨ Solid");
  });

  it("shimmers the idea being rewritten", () => {
    const html = render({ ...idleCardView, idea: () => ({ tweaked: "spicier" }) });
    expect(html).toContain("is-rewriting");
    expect(html).toContain("Rewriting… 🌶️");
  });

  it("reflects what the creator did, from the view context", () => {
    const html = render({
      ...idleCardView,
      ideaNumber: () => 1,
      idea: () => ({ opened: true, killed: true }),
      rule: () => "accepted",
    });
    expect(html).toContain("Opened in X");
    expect(html).toContain("June will check how it did next time.");
    expect(html).toContain("is-gone");
    expect(html).toContain("June will remember that.");
    expect(html).not.toContain("Keep it");
  });

  it("disables actions in preview", () => {
    const html = render({ ...idleCardView, preview: true });
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Post on/);
  });

  it("renders custom layouts with Text and Button", () => {
    const html = render(
      idleCardView,
      'root = Stack([h, t, b])\nh = CardHeader("Your week")\nt = Text("Monday", "label")\nb = Button("Plan more", @ToAssistant("Plan more"))',
    );
    expect(html).toContain("Your week");
    expect(html).toContain("jn-text--label");
    expect(html).toContain("Plan more");
  });

  it("helpers", () => {
    expect(actionPlan("KillIdea", { draftId: ID })).toEqual({
      steps: [{ type: "custom_action", name: "KillIdea", params: { draftId: ID } }],
    });
    expect([scoreTone(9), scoreTone(6), scoreTone(2)]).toEqual(["hot", "warm", "cool"]);
    expect([vibe(10), vibe(7), vibe(5)]).toEqual(["🔥 Hot pick", "✨ Solid", "🌱 Worth a try"]);
    const card = (id: string) => ({
      type: "element",
      typeName: "PostCard",
      props: { draftId: id },
    });
    const label = { type: "element", typeName: "Text", props: { text: "Mon" } };
    expect(groupPostCards([label, card("1"), card("2"), label, card("3")])).toEqual([
      label,
      { deck: [card("1"), card("2")] },
      label,
      { deck: [card("3")] },
    ]);
    expect(isEvergreen(" Evergreen ")).toBe(true);
  });
});
