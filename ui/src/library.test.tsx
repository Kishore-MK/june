import { Renderer } from "@openuidev/react-lang";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { draftsToOpenUI } from "@/card/openui-lang";
import { type CardView, CardViewContext, idleCardView } from "./card-context";
import { actionPlan, isEvergreen, juneLibrary, scoreTone } from "./library";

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

  it("renders the default card: header, rule, idea text (escaped) and both primary actions", () => {
    const html = render();
    expect(html).toContain("1 idea for today");
    expect(html).toContain("For @june on X");
    expect(html).toContain("June noticed");
    expect(html).toContain("End X posts with a question");
    expect(html).toContain("Hot take: &lt;b&gt;latte&lt;/b&gt; art is overrated");
    expect(html).toContain("#homecafe");
    expect(html).toContain('aria-label="Score 8 out of 10"');
    expect(html).toContain("Post on X");
    expect(html).toContain("Copy for IG");
    expect(html).toMatch(/Spicier[\s\S]*Shorter[\s\S]*Kill/);
    // The platform toggle names what it shows, and the score reads as a score.
    expect(html).toMatch(/role="tab"[^>]*>X post</);
    expect(html).toMatch(/role="tab"[^>]*>IG caption</);
    expect(html).toContain('class="jn-score__of">/10<');
  });

  it("confirms a Spicier or Shorter tap was sent to Claude", () => {
    const html = render({ ...idleCardView, idea: () => ({ tweaked: "spicier" }) });
    expect(html).toContain("Asked Claude for a spicier version.");
  });

  it("reflects what the creator did, from the view context", () => {
    const html = render({
      ideaNumber: () => 1,
      idea: () => ({ opened: true, copied: "manual", killed: true }),
      rule: () => "accepted",
      preview: false,
    });
    expect(html).toContain("Opened in X");
    expect(html).toContain("jn-copybox__area");
    expect(html).toContain("is-gone");
    expect(html).toContain("Saved. June will do this from now on.");
    expect(html).not.toContain("Yes, keep it");
  });

  it("disables actions in preview", () => {
    const html = render({ ...idleCardView, preview: true });
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*Post on X/);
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
    expect(isEvergreen(" Evergreen ")).toBe(true);
  });
});
