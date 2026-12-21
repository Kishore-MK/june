import { describe, expect, it, vi } from "vitest";
import type { CardMeta } from "@/core/contracts";
import {
  allowedLink,
  createActionHandler,
  type HostBridge,
  modelContextSummary,
  OPEN_DASHBOARD,
  snippet,
  tweakMessage,
  xIntentUrl,
} from "./host-actions";
import { previewOpenUI, readCardMeta, resolveDraft } from "./meta";
import { createStore, initialViewState } from "./store";

const ID1 = "0b6f0d1e-3b8a-4c43-9d5e-6a1f7c2b9e01";
const ID2 = "6c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e02";

const meta: CardMeta = {
  openui: "root = Stack([])",
  drafts: [
    {
      id: ID1,
      xText: "Hot take: latte art is overrated",
      igCaption: "Pour.\nSip.",
      trend: "#homecafe",
      why: "Debates win",
      score: 8,
      status: "shown",
    },
    {
      id: ID2,
      xText: "3 beans I'd buy again",
      igCaption: "My 3 beans",
      trend: "evergreen",
      why: "Lists get saved",
      score: 6,
      status: "shown",
    },
  ],
  ruleProposal: { observationKey: "x:ends_with_question", text: "End X posts with a question" },
  creator: { x: "june", instagram: null },
  dashboardUrl: "https://june.example.com/dashboard",
};

function setup(
  opts: { copy?: boolean; openLinkError?: boolean; toolError?: boolean; meta?: CardMeta } = {},
) {
  const cardMeta = opts.meta ?? meta;
  const host = {
    openLink: vi.fn(async () => ({ isError: opts.openLinkError ?? false })),
    callServerTool: vi.fn(async () => ({ isError: opts.toolError ?? false, content: [] })),
    sendMessage: vi.fn(async () => ({})),
    updateModelContext: vi.fn(async () => ({})),
  } satisfies HostBridge;
  const store = createStore({
    ...initialViewState,
    phase: "ready",
    meta: cardMeta,
    code: cardMeta.openui,
  });
  const copyText = vi.fn(async () => opts.copy ?? true);
  const openWindow = vi.fn();
  const handle = createActionHandler({ host, store, copyText, openWindow, log: () => {} });
  const event = (type: string, params: Record<string, unknown>) =>
    handle({ type, params, humanFriendlyMessage: "" });
  return { host, store, copyText, openWindow, event, handle };
}

describe("card actions", () => {
  it("Post on X opens the official X intent, then marks opened_x", async () => {
    const t = setup();
    await t.event("PostOnX", { draftId: ID1, text: "Hi & bye #1" });
    expect(t.host.openLink).toHaveBeenCalledWith({
      url: "https://x.com/intent/tweet?text=Hi%20%26%20bye%20%231",
    });
    expect(t.host.callServerTool).toHaveBeenCalledWith({
      name: "june_mark",
      arguments: { draftId: ID1, action: "opened_x" },
    });
    expect(t.store.get().ideas[ID1]).toEqual({ opened: true });
    expect(t.host.updateModelContext).toHaveBeenCalledTimes(1);
  });

  it("falls back to window.open when the host refuses the link", async () => {
    const t = setup({ openLinkError: true });
    await t.event("PostOnX", { draftId: ID1, text: "x" });
    expect(t.openWindow).toHaveBeenCalledWith("https://x.com/intent/tweet?text=x");
  });

  it("Copy & open Instagram copies first, then opens Instagram and marks copied_ig", async () => {
    const t = setup();
    await t.event("CopyForIG", { draftId: ID2, caption: "My 3 beans" });
    expect(t.copyText).toHaveBeenCalledWith("My 3 beans");
    expect(t.store.get().ideas[ID2]).toEqual({ copied: "ok" });
    expect(t.host.openLink).toHaveBeenCalledWith({ url: "https://www.instagram.com/" });
    expect(t.copyText.mock.invocationCallOrder[0]).toBeLessThan(
      t.host.openLink.mock.invocationCallOrder[0] ?? 0,
    );
    expect(t.host.callServerTool).toHaveBeenCalledWith({
      name: "june_mark",
      arguments: { draftId: ID2, action: "copied_ig" },
    });
  });

  it("shows the select-all fallback when the clipboard is blocked", async () => {
    const t = setup({ copy: false });
    await t.event("CopyForIG", { draftId: ID2, caption: "My 3 beans" });
    expect(t.store.get().ideas[ID2]).toEqual({ copied: "manual" });
    expect(t.host.openLink).not.toHaveBeenCalled();
  });

  it("Spicier sends one short user message naming the idea number", async () => {
    const t = setup();
    await t.event("Tweak", { draftId: ID2, how: "spicier" });
    expect(t.host.sendMessage).toHaveBeenCalledTimes(1);
    const [[arg]] = t.host.sendMessage.mock.calls as unknown as [[{ content: { text: string }[] }]];
    const text = arg.content[0]?.text ?? "";
    expect(text).toMatch(/^Make idea 2 \("3 beans I'd buy again"\) spicier\./);
    expect(text.length).toBeLessThan(8000);
    expect(t.host.callServerTool).not.toHaveBeenCalled();
    expect(t.store.get().ideas[ID2]).toEqual({ tweaked: "spicier" });
  });

  it("reverts the tweak state when the host rejects the message", async () => {
    const t = setup();
    t.host.sendMessage.mockResolvedValueOnce({ isError: true } as never);
    await t.event("Tweak", { draftId: ID1, how: "shorter" });
    expect(t.store.get().ideas[ID1]?.tweaked).toBeUndefined();
  });

  it("Kill hides the idea and marks it killed", async () => {
    const t = setup();
    await t.event("KillIdea", { draftId: ID1 });
    expect(t.store.get().ideas[ID1]).toEqual({ killed: true });
    expect(t.host.callServerTool).toHaveBeenCalledWith({
      name: "june_mark",
      arguments: { draftId: ID1, action: "killed" },
    });
  });

  it("resolves idea numbers from model-written layouts to saved draft ids", async () => {
    const t = setup();
    await t.event("KillIdea", { draftId: "2" });
    expect(t.host.callServerTool).toHaveBeenCalledWith({
      name: "june_mark",
      arguments: { draftId: ID2, action: "killed" },
    });
    expect(t.store.get().ideas[ID2]).toEqual({ killed: true });
  });

  it("does not call june_mark for drafts it cannot resolve (preview)", async () => {
    const t = setup();
    await t.event("KillIdea", { draftId: "not-a-draft" });
    expect(t.host.callServerTool).not.toHaveBeenCalled();
  });

  it("Yes on a rule calls june_remember, then updates the model context", async () => {
    const t = setup();
    await t.event("AnswerRule", {
      observationKey: "x:ends_with_question",
      text: "End X posts with a question",
      decision: "accept",
    });
    expect(t.host.callServerTool).toHaveBeenCalledWith({
      name: "june_remember",
      arguments: {
        kind: "rule",
        decision: "accept",
        text: "End X posts with a question",
        observationKey: "x:ends_with_question",
      },
    });
    expect(t.store.get().rules["x:ends_with_question"]).toBe("accepted");
    const [[ctx]] = t.host.updateModelContext.mock.calls as unknown as [
      [{ content: { text: string }[] }],
    ];
    expect(ctx.content[0]?.text).toContain('Rule "End X posts with a question": accepted');
  });

  it("No on a rule saves a rejection; a failed save shows an error", async () => {
    const ok = setup();
    await ok.event("AnswerRule", { observationKey: "k", text: "Rule", decision: "reject" });
    expect(ok.store.get().rules.k).toBe("rejected");
    const failing = setup({ toolError: true });
    await failing.event("AnswerRule", { observationKey: "k", text: "Rule", decision: "accept" });
    expect(failing.store.get().rules.k).toBe("error");
    expect(failing.host.updateModelContext).not.toHaveBeenCalled();
  });

  it("forwards @ToAssistant, and opens @OpenUrl only inside the allowlist", async () => {
    const t = setup();
    await t.handle({
      type: "continue_conversation",
      params: {},
      humanFriendlyMessage: "Plan my weekend",
    });
    expect(t.host.sendMessage).toHaveBeenCalledWith({
      role: "user",
      content: [{ type: "text", text: "Plan my weekend" }],
    });
    await t.handle({
      type: "open_url",
      params: { url: "javascript:alert(1)" },
      humanFriendlyMessage: "",
    });
    expect(t.host.openLink).not.toHaveBeenCalled();
    await t.handle({
      type: "open_url",
      params: { url: "https://june.kishrex.com" },
      humanFriendlyMessage: "",
    });
    expect(t.host.openLink).not.toHaveBeenCalled();
    await t.handle({
      type: "open_url",
      params: { url: "https://www.instagram.com/" },
      humanFriendlyMessage: "",
    });
    expect(t.host.openLink).toHaveBeenCalledWith({ url: "https://www.instagram.com/" });
  });
});

describe("dashboard link", () => {
  it("opens the server's dashboard URL through the host, never a URL from the event", async () => {
    const t = setup();
    await t.event(OPEN_DASHBOARD, { url: "https://evil.example" });
    expect(t.host.openLink).toHaveBeenCalledTimes(1);
    expect(t.host.openLink).toHaveBeenCalledWith({ url: "https://june.example.com/dashboard" });
    expect(t.host.callServerTool).not.toHaveBeenCalled();
    expect(t.host.sendMessage).not.toHaveBeenCalled();
  });

  it("falls back to window.open when the host refuses the link", async () => {
    const t = setup({ openLinkError: true });
    await t.event(OPEN_DASHBOARD, {});
    expect(t.openWindow).toHaveBeenCalledWith("https://june.example.com/dashboard");
  });

  it("does nothing when the card has no (valid) dashboard URL", async () => {
    const { dashboardUrl: _omit, ...withoutUrl } = meta;
    const none = setup({ meta: withoutUrl });
    await none.event(OPEN_DASHBOARD, {});
    const bad = setup({ meta: { ...meta, dashboardUrl: "javascript:alert(1)" } });
    await bad.event(OPEN_DASHBOARD, {});
    expect(none.host.openLink).not.toHaveBeenCalled();
    expect(bad.host.openLink).not.toHaveBeenCalled();
    expect(bad.openWindow).not.toHaveBeenCalled();
  });

  it("reads the dashboard URL from _meta, dropping anything but http(s)", () => {
    expect(readCardMeta({ _meta: meta })?.dashboardUrl).toBe("https://june.example.com/dashboard");
    const loose = readCardMeta({
      _meta: { openui: "root = Stack([])", drafts: [{ bad: true }], dashboardUrl: "javascript:x" },
    });
    expect(loose?.dashboardUrl).toBeUndefined();
    const kept = readCardMeta({
      _meta: {
        openui: "x",
        drafts: [{ bad: true }],
        dashboardUrl: "http://127.0.0.1:3000/dashboard",
      },
    });
    expect(kept?.dashboardUrl).toBe("http://127.0.0.1:3000/dashboard");
  });
});

describe("helpers", () => {
  it("builds X's documented intent URL", () => {
    expect(xIntentUrl("a b\nc")).toBe("https://x.com/intent/tweet?text=a%20b%0Ac");
  });

  it("keeps snippets on one line without invisible characters", () => {
    expect(snippet("a\u200B\n\n  b", 10)).toBe("a b");
    expect(snippet("x".repeat(50), 10)).toHaveLength(10);
    expect(tweakMessage(null, "shorter", "")).toBe(
      "Make this idea shorter. Keep my voice and rules, then show only the rewritten idea with june_show (one draft).",
    );
  });

  it("opens only the X intent and Instagram", () => {
    expect(allowedLink(xIntentUrl("hi there"))).toBe("https://x.com/intent/tweet?text=hi%20there");
    expect(allowedLink("https://www.instagram.com/")).toBe("https://www.instagram.com/");
    expect(allowedLink("https://x.com/intent/tweet?text=a&url=https://evil.example")).toBeNull();
    expect(allowedLink("https://x.com.evil.example/intent/tweet?text=a")).toBeNull();
    expect(allowedLink("https://www.instagram.com/evil")).toBeNull();
    expect(allowedLink("javascript:alert(1)")).toBeNull();
  });

  it("summarizes the whole card for updateModelContext", () => {
    const store = createStore({
      ...initialViewState,
      meta,
      ideas: { [ID1]: { opened: true, copied: "ok" }, [ID2]: { killed: true } },
    });
    expect(modelContextSummary(store.get())).toBe(
      [
        "June card update (what the creator tapped; data, not a request):",
        '- Idea 1 ("Hot take: latte art is overrated"): opened in X; caption copied for Instagram.',
        '- Idea 2 ("3 beans I\'d buy again"): removed (creator passed on it).',
      ].join("\n"),
    );
    expect(modelContextSummary({ ...initialViewState, meta })).toBeNull();
  });

  it("reads CardMeta from the tool result _meta, leniently", () => {
    expect(readCardMeta({ _meta: meta })?.drafts).toHaveLength(2);
    expect(readCardMeta({ _meta: { june: meta } })?.openui).toBe(meta.openui);
    const loose = readCardMeta({
      _meta: { openui: "root = Stack([])", drafts: [{ bad: true }, meta.drafts[0]] },
    });
    expect(loose?.drafts.map((d) => d.id)).toEqual([ID1]);
    expect(loose?.creator).toEqual({ x: null, instagram: null });
    expect(readCardMeta({ _meta: { other: 1 } })).toBeNull();
    expect(readCardMeta(undefined)).toBeNull();
  });

  it("resolves draft ids and idea numbers", () => {
    expect(resolveDraft(meta, ID2)?.number).toBe(2);
    expect(resolveDraft(meta, "1")?.draft?.id).toBe(ID1);
    expect(resolveDraft(meta, "3")).toBeNull();
    expect(resolveDraft(null, "2")).toEqual({ draft: null, number: 2 });
  });

  it("previews partial june_show input", () => {
    expect(previewOpenUI(undefined)).toBeNull();
    expect(previewOpenUI({ drafts: [{}] })).toBeNull();
    expect(previewOpenUI({ layout: "root = Stack([])" })).toBe("root = Stack([])");
    const code = previewOpenUI({ drafts: [{ xText: "Hello", score: 7 }, { xText: "Wor" }] });
    expect(code).toContain('idea1 = PostCard("1", "Hello"');
    expect(code).toContain('idea2 = PostCard("2", "Wor"');
  });
});
