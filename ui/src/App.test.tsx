import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CardMeta } from "@/core/contracts";
import { DashboardLink, JuneCard } from "./App";
import { createActionHandler, type HostBridge, OPEN_DASHBOARD } from "./host-actions";
import { createStore, initialViewState, type ViewState } from "./store";

const DASHBOARD = "https://june.example.com/dashboard";

const meta: CardMeta = {
  openui: 'root = Stack([CardHeader("Your ideas")])',
  drafts: [
    {
      id: "0b6f0d1e-3b8a-4c43-9d5e-6a1f7c2b9e01",
      xText: "Hot take: latte art is overrated",
      igCaption: "Pour.\nSip.",
      trend: "#homecafe",
      why: "Debates win",
      score: 8,
      status: "shown",
    },
  ],
  creator: { x: "june", instagram: null },
  dashboardUrl: DASHBOARD,
};

const app = {
  callServerTool: vi.fn(),
  requestDisplayMode: vi.fn(),
  updateModelContext: vi.fn(),
} as unknown as Parameters<typeof JuneCard>[0]["app"];

function render(state: Partial<ViewState>) {
  const store = createStore({ ...initialViewState, ...state });
  return renderToStaticMarkup(<JuneCard app={app} store={store} onAction={() => {}} />);
}

describe("dashboard link under the card", () => {
  it("shows a quiet link to the server's dashboard URL under a saved card", () => {
    const html = render({ phase: "ready", meta, code: meta.openui });
    expect(html).toContain("See every idea on your dashboard");
    expect(html).toMatch(
      new RegExp(
        `<a class="jn-dash" href="${DASHBOARD}" target="_blank" rel="noopener noreferrer"`,
      ),
    );
    // It sits after the OpenUI card, as chrome.
    expect(html.indexOf("Your ideas")).toBeLessThan(html.indexOf("jn-dash"));
  });

  it("is hidden without a URL, while streaming a preview, and on errors", () => {
    const { dashboardUrl: _omit, ...withoutUrl } = meta;
    expect(render({ phase: "ready", meta: withoutUrl, code: meta.openui })).not.toContain(
      "jn-dash",
    );
    expect(render({ phase: "preview", meta: null, code: meta.openui })).not.toContain("jn-dash");
    expect(render({ phase: "error", meta, code: meta.openui, error: "x" })).not.toContain(
      "jn-dash",
    );
  });

  it("tapping it opens the dashboard through the host's openLink", async () => {
    const host = {
      openLink: vi.fn(async () => ({})),
      callServerTool: vi.fn(async () => ({})),
      sendMessage: vi.fn(async () => ({})),
      updateModelContext: vi.fn(async () => ({})),
    } satisfies HostBridge;
    const store = createStore({ ...initialViewState, phase: "ready", meta, code: meta.openui });
    const handle = createActionHandler({ host, store, copyText: async () => true, log: () => {} });
    let opening: Promise<void> | undefined;
    const link = DashboardLink({
      url: DASHBOARD,
      onOpen: () => {
        opening = handle({ type: OPEN_DASHBOARD, params: {}, humanFriendlyMessage: "" });
      },
    }) as ReactElement<{ onClick: (e: { preventDefault(): void }) => void }>;

    const preventDefault = vi.fn();
    link.props.onClick({ preventDefault });
    await opening;

    // The sandboxed iframe never navigates itself; the host opens the link.
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(host.openLink).toHaveBeenCalledWith({ url: DASHBOARD });
  });
});
