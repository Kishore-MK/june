import { Renderer } from "@openuidev/react-lang";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { draftsToOpenUI } from "@/card/openui-lang";
import type { Draft, ImagePlan, MediaItem, VideoPlan } from "@/core/contracts";
import { type CardView, CardViewContext, idleCardView } from "./card-context";
import {
  actionPlan,
  groupPostCards,
  ImagePlanView,
  isEvergreen,
  juneLibrary,
  MakeActions,
  ProfileEditor,
  ProfileView,
  plain,
  ReelActions,
  ReelPlanView,
  scoreTone,
  VideoPlanView,
  vibe,
  XPostPreview,
} from "./library";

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
      "FormatPicker",
      "ProfileCard",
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
      "MakeReel",
      "Tweak",
      "KillIdea",
      "AnswerRule",
    ]);
    expect(juneLibrary.root).toBe("Stack");
  });

  it("renders the default card: greeting, rule, the idea as a post (escaped) and its actions", () => {
    const html = render({ ...idleCardView, creator: { x: "june", instagram: null } });
    // Monochrome: the server's "Hey @june 👋" greeting shows without the emoji.
    expect(html).toContain('<h2 class="jn-hello__title">Hey @june</h2>');
    expect(html).toContain("1 post ready for today");
    expect(html).toContain(">June noticed<");
    expect(html).toContain("End X posts with a question");
    expect(html).toContain("Hot take: &lt;b&gt;latte&lt;/b&gt; art is overrated");
    expect(html).toContain("@june");
    expect(html).toContain("· now");
    expect(html).toMatch(/<dt>Trend<\/dt><dd[^>]*><span class="jn-facts__trend">#homecafe</);
    expect(html).toMatch(/<dt>Why<\/dt><dd class="jn-why">Debates win</);
    expect(html).toContain('aria-label="Hot pick: score 8 out of 10"');
    expect(html).toContain('style="width:80%"');
    expect(html).toMatch(/Post on <svg/);
    expect(html).toMatch(/>Spicier<[\s\S]*>Shorter<[\s\S]*>Skip</);
    // One black element per idea: the rule's answer is an outline pill, the idea's action is black.
    expect(html).toMatch(/jn-btn--soft[^"]*"[^>]*>Keep it</);
    expect(html).toMatch(/jn-btn--primary[^"]*"[^>]*>Post on/);
    expect(html).not.toMatch(/\p{Extended_Pictographic}/u);
    // "Post to" switch: X is chosen first and shown by its logo (named "X" for screen readers).
    expect(html).toContain("Post to");
    expect(html).toMatch(
      /role="tab" aria-selected="true" aria-label="X" class="jn-tab is-on"><svg[\s\S]*?<\/svg><\/button>/,
    );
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
    expect(html).toContain('<span class="jn-facts__trend">Evergreen</span>');
    expect(html).toContain("Worth a try");
    expect(html).toContain("Solid");
  });

  it("shimmers the idea being rewritten", () => {
    const html = render({ ...idleCardView, idea: () => ({ tweaked: "spicier" }) });
    expect(html).toContain("is-rewriting");
    expect(html).toContain("Making it spicier…");
  });

  it("reflects what the creator did, from the view context", () => {
    const html = render({
      ...idleCardView,
      ideaNumber: () => 1,
      idea: () => ({ opened: true, killed: true }),
      rule: () => "accepted",
    });
    expect(html).toMatch(/jn-btn--primary is-done"[^>]*>Opened in X</);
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
      'root = Stack([h, t, b, s])\nh = CardHeader("Your week ✨")\nt = Text("Monday ☕️", "label")\nb = Button("Plan more 🚀", @ToAssistant("Plan more"))\ns = TrendChip("evergreen")',
    );
    expect(html).toContain(">Your week</h2>");
    expect(html).toContain('<p class="jn-text jn-text--label">Monday</p>');
    expect(html).toContain(">Plan more</button>");
    expect(html).toMatch(
      /class="jn-trend"[^>]*><svg[\s\S]*?<span class="jn-trend__label">Evergreen</,
    );
  });

  it("helpers", () => {
    expect(actionPlan("KillIdea", { draftId: ID })).toEqual({
      steps: [{ type: "custom_action", name: "KillIdea", params: { draftId: ID } }],
    });
    expect([scoreTone(9), scoreTone(6), scoreTone(2)]).toEqual(["hot", "warm", "cool"]);
    expect([vibe(10), vibe(7), vibe(5)]).toEqual(["Hot pick", "Solid", "Worth a try"]);
    expect(plain("Hey @maya 👋")).toBe("Hey @maya");
    expect(plain("👩‍💻 Dev ❤️ week")).toBe("Dev week");
    expect(plain("#homecafe 3 posts")).toBe("#homecafe 3 posts");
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

describe("Reels and the exact X preview", () => {
  const REEL = {
    hook: "The $2 upgrade your latte is missing",
    caption: "Cinnamon on the foam.\n\n#homecafe",
    audio: "Soft lo-fi",
    aroll: [
      { line: "Stop buying syrups.", seconds: 3 },
      { line: "Do this instead.", seconds: 4 },
    ],
    broll: [
      { shot: "Shaking cinnamon on foam", seconds: 3, source: "film" as const },
      {
        shot: "Cinnamon dust falling",
        seconds: 5,
        source: "ai" as const,
        prompt: "Macro slow motion of cinnamon dust falling onto latte foam",
        onScreenText: "$2",
      },
    ],
    references: [
      { title: "Top home cafe reel", url: "https://www.instagram.com/reel/abc", why: "Same hook" },
    ],
  };
  const LONG_X = `Line one\n\nLine two ${"x".repeat(200)}`;

  it("shows the X post in full, with its line breaks, count and the 'exactly' note", () => {
    const html = renderToStaticMarkup(<XPostPreview text={LONG_X} handle="june" />);
    expect(html).toContain(`<p class="jn-post__text">${LONG_X}</p>`);
    expect(html).not.toContain("is-clamped");
    expect(html).toContain(`${[...LONG_X].length}/280`);
    expect(html).toContain("This is exactly what will be posted");
    expect(html).toContain("@june");
  });

  it("passes the reel through OpenUI and shows A-roll, B-roll with Film/AI tags and references", () => {
    const withReel = draftsToOpenUI({
      drafts: [
        { id: ID, xText: "x", igCaption: "c", trend: "evergreen", why: "w", score: 7, reel: REEL },
      ],
    });
    expect(withReel).toMatch(/PostCard\("[^"]+", "x", "c", "evergreen", "w", 7, \{hook: /);
    const html = renderToStaticMarkup(<ReelPlanView reel={REEL} />);
    expect(html).toContain("Reel · 9:16 · 8s");
    expect(html).toContain('<p class="jn-reel__hook">The $2 upgrade your latte is missing</p>');
    expect(html).toContain("A-roll · say this");
    expect(html).toMatch(
      /0:00<\/span>[\s\S]*Stop buying syrups\.[\s\S]*0:03<\/span>[\s\S]*Do this instead\./,
    );
    expect(html).toMatch(/<span class="jn-tag">Film<\/span>Shaking cinnamon on foam/);
    expect(html).toMatch(/<span class="jn-tag">AI<\/span>Cinnamon dust falling · “\$2”/);
    expect(html).toContain("Macro slow motion of cinnamon dust");
    expect(html).toContain("Soft lo-fi");
    expect(html).toContain('href="https://www.instagram.com/reel/abc"');
    // No emoji (the ↗ link arrow is the only symbol, as on the dashboard link).
    expect(html.replace(/↗/g, "")).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("shows only the idea's platforms: no switch for an X-only or a Reel-only idea", () => {
    const one = { trend: "evergreen", why: "w", score: 7 };
    const xOnly = render(
      idleCardView,
      draftsToOpenUI({ drafts: [{ id: ID, ...one, xText: "Only on X" }] }),
    );
    expect(xOnly).toContain("Only on X");
    expect(xOnly).not.toContain('role="tablist"');
    expect(xOnly).not.toContain("Instagram");
    // X is shown by its logo alone (the logo is the name); screen readers still hear "X".
    expect(xOnly).toMatch(
      /<span class="jn-tab is-on" role="img" aria-label="X"><svg[^>]*>[\s\S]*?<\/svg><\/span>/,
    );

    const reelOnly = render(
      idleCardView,
      draftsToOpenUI({ drafts: [{ id: ID, ...one, igCaption: REEL.caption, reel: REEL }] }),
    );
    expect(reelOnly).not.toContain('role="tablist"');
    expect(reelOnly).toContain("Instagram");
    expect(reelOnly).toContain(REEL.hook);
    expect(reelOnly).toContain("Make this Reel");
    expect(reelOnly).not.toContain("Post on");

    const both = render(
      idleCardView,
      draftsToOpenUI({ drafts: [{ id: ID, ...one, xText: "On X", reel: REEL }] }),
    );
    expect(both).toContain('role="tablist"');
    expect(both).toMatch(/aria-label="X"[^>]*><svg[^>]*>[\s\S]*?<\/svg><\/button>/);
    expect(both).toMatch(/<\/svg>Instagram<\/button>/);
  });

  it("Make this Reel: cost, making, connect and Watch Reel states, one black pill each", () => {
    const base = {
      fire: () => {},
      draftId: ID,
      caption: "c",
      canMake: true,
      copied: false,
      disabled: false,
      videoUrl: null,
    };
    const idle = renderToStaticMarkup(<ReelActions {...base} state={undefined} />);
    expect(idle).toMatch(/jn-btn--primary[^"]*"[^>]*>Make this Reel</);
    expect(idle).toMatch(/jn-btn--soft[^"]*"[^>]*>Copy caption</);
    const cost = renderToStaticMarkup(
      <ReelActions {...base} state={{ step: "confirm", credits: 12, seconds: 8, clips: 1 }} />,
    );
    expect(cost).toContain("Uses about 12 Higgsfield credits · 8s video");
    expect(cost).toMatch(/jn-btn--primary[^"]*"[^>]*>Make it</);
    expect(cost).toMatch(/jn-btn--soft[^"]*"[^>]*>Cancel</);
    const making = renderToStaticMarkup(<ReelActions {...base} state={{ step: "making" }} />);
    expect(making).toContain("Making your Reel… usually 1–3 min");
    const slow = renderToStaticMarkup(<ReelActions {...base} state={{ step: "slow" }} />);
    expect(slow).toContain("Check your June dashboard");
    const connect = renderToStaticMarkup(
      <ReelActions {...base} state={{ step: "connect", url: "https://june.test/dashboard" }} />,
    );
    expect(connect).toMatch(/>Connect Higgsfield/);
    expect(connect).toContain("Reels are made on your Higgsfield account.");
    const watch = renderToStaticMarkup(
      <ReelActions {...base} videoUrl="https://cdn.higgsfield.ai/v.mp4" state={undefined} />,
    );
    expect(watch).toMatch(/jn-btn--primary[^"]*"[^>]*>Watch Reel/);
    expect(watch).not.toContain("Make this Reel");
    const clips = renderToStaticMarkup(
      <ReelActions
        {...base}
        state={{
          step: "done",
          videoUrl: "https://a.test/1.mp4",
          videoUrls: ["https://a.test/1.mp4", "https://a.test/2.mp4"],
        }}
      />,
    );
    expect(clips).toContain("Watch clip 1");
    expect(clips).toContain("Clip 2 ↗");
    const film = renderToStaticMarkup(<ReelActions {...base} canMake={false} state={undefined} />);
    expect(film).not.toContain("Make this Reel");
    expect(film).toContain("You film this one");
    for (const html of [idle, cost, connect, watch]) {
      expect(html.match(/jn-btn--primary/g)).toHaveLength(1);
    }
  });

  it("the PostCard uses the saved draft's Reel and video from the view context", () => {
    const view: CardView = {
      ...idleCardView,
      draft: () => ({
        id: ID,
        xText: "x",
        igCaption: "c",
        trend: "evergreen",
        why: "w",
        score: 7,
        status: "shown",
        reel: REEL,
        videoUrl: "https://cdn.higgsfield.ai/v.mp4",
      }),
    };
    const html = render(view);
    // X tab first: the post preview with Post on X.
    expect(html).toContain("This is exactly what will be posted");
    expect(html).toMatch(/Post on <svg/);
  });
});

describe("Formats: picker, plans, frames and Make (plans/13)", () => {
  const DEMO: VideoPlan = {
    hook: { say: "I tried to break my own support agent.", onScreen: "Trying to break my agent" },
    seconds: 78,
    beats: [
      {
        at: 0,
        say: "I tried to break my own agent.",
        show: "My face, then the chat",
        source: "film",
      },
      { at: 3, say: "Attempt one: it never arrived.", show: "Screen: the chat", source: "screen" },
      {
        at: 18,
        show: "A parcel on a doorstep",
        source: "ai",
        prompt: "A cardboard parcel on a doorstep at dusk, slow push-in, soft light",
      },
      { at: 72, show: "Comment “agent” for the prompt", source: "graphic" },
    ],
    ending: "A good agent knows when to say no.",
    references: [
      {
        title: "I tried to return a kettle to 5 AI agents",
        url: "https://www.youtube.com/watch?v=k1",
        why: "Same break-it arc, 1.2M views",
      },
    ],
  };
  const CAROUSEL: ImagePlan = {
    takeaway: "Your grinder matters more than your machine.",
    slides: [
      { headline: "Grinder first", visual: "Two cups side by side", source: "ai", prompt: "p1" },
      {
        headline: "Why it matters",
        visual: "Particle sizes, labelled",
        source: "ai",
        prompt: "p2",
      },
      { headline: "My numbers", visual: "My own shot log", source: "screenshot" },
    ],
  };
  const both = { x: "maya", instagram: "maya.ig" };
  const draftWith = (extra: Partial<Draft>): Draft => ({
    id: ID,
    trend: "evergreen",
    why: "w",
    score: 8,
    status: "shown",
    ...extra,
  });
  const card = (view: CardView, d: Draft) =>
    render({ ...view, draft: () => d }, draftsToOpenUI({ drafts: [d], creator: view.creator }));
  const picker = (creator: CardView["creator"]) =>
    render(
      { ...idleCardView, creator },
      draftsToOpenUI({
        drafts: [],
        creator,
        ask: { suggested: "podcast_clip", why: "Your talk with Sam is trending this week" },
      }),
    );

  it("FormatPicker lists only formats the creator can post: no Text post without X", () => {
    const igOnly = picker({ x: null, instagram: "maya.ig" });
    expect(igOnly).toContain("What do you want to make today?");
    for (const label of [
      "Demo video",
      "Podcast clip",
      "Talking video",
      "AI video",
      "Diagram",
      "Carousel",
    ])
      expect(igOnly).toContain(`>${label}<`);
    expect(igOnly).not.toContain("Text post");
    const withX = picker({ x: "maya", instagram: null });
    expect(withX).toMatch(/>Text post<[\s\S]*?>X only</);
    expect(igOnly).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("FormatPicker marks June's pick and shows its why", () => {
    const html = picker(both);
    // June's pick comes first, marked, with Claude's one-line reason.
    expect(html.indexOf(">Podcast clip<")).toBeLessThan(html.indexOf(">Demo video<"));
    expect(html).toMatch(
      /class="jn-pick is-suggested"[^>]*>[\s\S]*?>Podcast clip<[\s\S]*?June&#x27;s pick[\s\S]*?Your talk with Sam is trending this week/,
    );
    expect(html.match(/is-suggested/g)).toHaveLength(1);
    expect(html).toContain("16:9 · 20–90 s");
  });

  it("video plan shows the hook, beats as m:ss with Say/Show and source tags Screen/Film/AI/Card", () => {
    const html = renderToStaticMarkup(
      <VideoPlanView
        format="demo_video"
        plan={DEMO}
        frame={{ aspect: "16:9", resolution: "720p" }}
      />,
    );
    expect(html).toContain("Demo video · 16:9 · 78 s");
    expect(html).toContain("I tried to break my own support agent.");
    expect(html).toContain("Trying to break my agent");
    expect(html).toMatch(/0:00<[\s\S]*?0:03<[\s\S]*?0:18<[\s\S]*?1:12</);
    expect(html).toMatch(/>Say<\/span>[^<]*Attempt one: it never arrived\./);
    expect(html).toMatch(/>Show<\/span>[^<]*Screen: the chat/);
    for (const tag of ["Film", "Screen", "AI", "Card"])
      expect(html).toContain(`<span class="jn-tag">${tag}</span>`);
    expect(html).toContain("A cardboard parcel on a doorstep");
    expect(html).toContain("A good agent knows when to say no.");
    expect(html).toContain('href="https://www.youtube.com/watch?v=k1"');
    expect(html.replace(/↗/g, "")).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("frame chips show the X and Instagram frames", () => {
    const html = card(
      { ...idleCardView, creator: both },
      draftWith({ format: "demo_video", xText: "x", igCaption: "c", video: DEMO }),
    );
    expect(html).toMatch(/aria-label="X frame"[\s\S]*?16:9 · 720p/);
    expect(html).toMatch(/aria-label="Instagram frame"[\s\S]*?9:16 · 720p/);
    expect(html.match(/June&#x27;s pick/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('Make button reads "Make for X · 16:9"', () => {
    const html = card(
      { ...idleCardView, creator: { x: "maya", instagram: null } },
      draftWith({ format: "demo_video", xText: "x", video: DEMO }),
    );
    expect(html).toMatch(/jn-btn--primary[^"]*"[^>]*>Make for X · 16:9</);
    expect(html).toContain("1 AI shot");
    // One black element per idea: Post on X steps back to an outline pill.
    expect(html).toMatch(/jn-btn--soft[^"]*"[^>]*>Post on/);
    expect(html.match(/jn-btn--primary/g)).toHaveLength(1);
    // Everything filmed: nothing for Higgsfield, and Post on X is the action.
    const filmed = card(
      { ...idleCardView, creator: { x: "maya", instagram: null } },
      draftWith({
        format: "demo_video",
        xText: "x",
        video: { ...DEMO, beats: DEMO.beats.filter((b) => b.source !== "ai") },
      }),
    );
    expect(filmed).not.toContain("Make for X");
    expect(filmed).toContain("Everything here is filmed or recorded by you.");
    expect(filmed).toMatch(/jn-btn--primary[^"]*"[^>]*>Post on/);
  });

  it("Make shows the cost, then making, per platform", () => {
    const base = {
      fire: () => {},
      draftId: ID,
      platform: "instagram" as const,
      frame: { aspect: "9:16" as const, resolution: "720p" as const },
      kind: "video" as const,
      count: 2,
      media: [],
      disabled: false,
    };
    const cost = renderToStaticMarkup(
      <MakeActions {...base} state={{ step: "confirm", credits: 45, count: 2 }} />,
    );
    expect(cost).toContain("Make 2 shots · about 45 credits");
    expect(cost).toMatch(/jn-btn--primary[^"]*"[^>]*>Make it</);
    const making = renderToStaticMarkup(<MakeActions {...base} state={{ step: "making" }} />);
    expect(making).toContain("Making 2 shots");
    const images = renderToStaticMarkup(
      <MakeActions
        {...base}
        kind="image"
        count={3}
        state={{ step: "confirm", credits: 6, count: 3 }}
      />,
    );
    expect(images).toContain("Make 3 images · about 6 credits");
    const connect = renderToStaticMarkup(
      <MakeActions {...base} state={{ step: "connect", url: null }} />,
    );
    expect(connect).toMatch(/>Connect Higgsfield/);
  });

  it("an image plan shows the takeaway and numbered slides", () => {
    const html = renderToStaticMarkup(
      <ImagePlanView
        format="carousel"
        plan={CAROUSEL}
        frame={{ aspect: "4:5", resolution: "2k" }}
        media={[]}
      />,
    );
    expect(html).toContain("Carousel · 4:5 · 3 slides");
    expect(html).toContain("Your grinder matters more than your machine.");
    expect(html).toMatch(
      />1<[\s\S]*?Grinder first[\s\S]*?>2<[\s\S]*?Why it matters[\s\S]*?>3<[\s\S]*?My numbers/,
    );
    expect(html).toContain('<span class="jn-tag">AI</span>');
    expect(html).toContain('<span class="jn-tag">Screenshot</span>');
  });

  it("made images render as thumbnails", () => {
    const media: MediaItem[] = [
      { kind: "image", url: "https://cdn.higgsfield.ai/s1.png", platform: "instagram", index: 0 },
      { kind: "image", url: "https://cdn.higgsfield.ai/s2.png", platform: "instagram", index: 1 },
      { kind: "image", url: "https://cdn.higgsfield.ai/x1.png", platform: "x", index: 0 },
    ];
    const html = renderToStaticMarkup(
      <ImagePlanView
        format="carousel"
        plan={CAROUSEL}
        frame={{ aspect: "4:5", resolution: "2k" }}
        media={media.filter((m) => m.platform === "instagram")}
      />,
    );
    expect(html.match(/<img /g)).toHaveLength(2);
    expect(html).toMatch(
      /<img[^>]*src="https:\/\/cdn\.higgsfield\.ai\/s1\.png"[^>]*alt="Slide 1: Grinder first"/,
    );
    expect(html).not.toContain("x1.png");
    expect(html).toContain("aspect-ratio:4 / 5");
  });

  it('a default shows the "Demo video · Change" chip', () => {
    const format = {
      default: "demo_video" as const,
      ask: false,
      current: null,
      picks: [],
      offerDefault: false,
      frames: {},
    };
    const html = render(
      { ...idleCardView, format },
      draftsToOpenUI({ drafts: [draftWith({ xText: "x" })], creator: both }),
    );
    expect(html).toMatch(
      /<button[^>]*class="jn-fmt"[^>]*>Demo video · <span[^>]*>Change<\/span><\/button>/,
    );
    expect(render(idleCardView)).not.toContain("jn-fmt");
  });

  it("Instagram note shows for a demo", () => {
    const html = card(
      { ...idleCardView, creator: both },
      draftWith({ format: "demo_video", xText: "x", igCaption: "c", video: DEMO }),
    );
    expect(html).toContain("Recut to 9:16 for Reels: screen on top, your face or captions below.");
  });

  it("an old Reel draft without a format still renders as before", () => {
    const html = card(
      { ...idleCardView, creator: { x: null, instagram: "maya.ig" } },
      draftWith({
        format: "ai_video",
        igCaption: "c",
        reel: { hook: "Old hook", caption: "c", shots: [{ prompt: "p", seconds: 4 }] },
      }),
    );
    expect(html).toContain("Old hook");
    expect(html).toContain("Make this Reel");
    expect(html).not.toContain("jn-frames");
  });
});

describe("What June learned about you", () => {
  const PROFILE = {
    topics: "AI agents and indie hacking",
    audience: "Solo founders",
    goal: "grow" as const,
    cadence: { x: 7, instagram: 3 },
    tone: ["nerdy" as const, "honest" as const],
    mainPlatform: "x" as const,
    evidence: {
      topics: "8 of your last 20 posts are about AI agents",
      cadence: "About 6 posts a week on X lately",
    },
  };
  const read = (state: CardView["profile"] = "idle") =>
    renderToStaticMarkup(
      <ProfileView profile={PROFILE} state={state} disabled={false} fire={() => {}} />,
    );

  it("shows each answer with its evidence, Looks right (black) and Edit", () => {
    const html = read();
    expect(html).toContain("What June learned about you");
    expect(html).toMatch(
      /<dt>Posts about<\/dt><dd><span class="jn-prow__value">AI agents and indie hacking<\/span><span class="jn-prow__why">8 of your last 20 posts are about AI agents</,
    );
    expect(html).toContain(">Solo founders<");
    expect(html).toContain(">Grow my audience<");
    expect(html).toContain("7 posts on X and 3 Reels a week");
    expect(html).toContain(">Nerdy, Honest<");
    expect(html).toMatch(/<dt>Mostly on<\/dt><dd><span class="jn-prow__value">X</);
    expect(html).toMatch(/jn-btn--primary[^"]*"[^>]*>Looks right</);
    expect(html).toMatch(/jn-btn--soft[^"]*"[^>]*>Edit</);
    expect(html.match(/jn-btn--primary/g)).toHaveLength(1);
  });

  it("says what is missing instead of guessing, and shows saving / saved / error", () => {
    const sparse = renderToStaticMarkup(
      <ProfileView profile={{ topics: "Coffee" }} state="idle" disabled={false} fire={() => {}} />,
    );
    expect(sparse).toContain("Not said yet");
    expect(sparse).toContain("Not set yet");
    expect(read("saving")).toContain("Saving…");
    expect(read("saved")).toContain("Saved. June will use this.");
    expect(read("saved")).not.toContain("Looks right");
    expect(read("error")).toContain("Couldn&#x27;t save that. Try again.");
  });

  it("the editor offers text fields and tap choices, with the current answers chosen", () => {
    const { evidence: _e, ...answers } = PROFILE;
    const html = renderToStaticMarkup(
      <ProfileEditor initial={answers} disabled={false} onSave={() => {}} onCancel={() => {}} />,
    );
    expect(html).toContain('value="AI agents and indie hacking"');
    expect(html).toContain('value="Solo founders"');
    expect(html).toMatch(/aria-pressed="true"[^>]*>Grow my audience</);
    expect(html).toMatch(/aria-pressed="true"[^>]*>7</);
    expect(html).toMatch(/aria-pressed="true"[^>]*>3</);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Nerdy</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Funny</);
    expect(html).toMatch(/type="submit"[^>]*>Save</);
    expect(html).toMatch(/>Cancel</);
  });

  it("renders first in the default card, before the ideas", () => {
    const code2 = draftsToOpenUI({
      drafts: [{ id: ID, xText: "x", igCaption: "c", trend: "evergreen", why: "w", score: 7 }],
      profile: PROFILE,
    });
    expect(code2).toMatch(/root = Stack\(\[header, profile, idea1\]\)/);
    const html = render(idleCardView, code2);
    expect(html.indexOf("What June learned about you")).toBeLessThan(html.indexOf("jn-idea"));
    const only = draftsToOpenUI({ drafts: [], profile: PROFILE });
    expect(only).toContain("Here's what June learned from your posts");
    expect(only).not.toContain("Ask June for fresh ideas");
  });
});
