import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DashboardView } from "./DashboardView";
import { type DashboardData, dailySeries } from "./data";
import { dashboardHref, filterOf, lastDays, parseView, percent } from "./format";

const NOW = new Date("2026-12-21T09:00:00Z");

describe("dashboard view settings", () => {
  it("reads status, range and done, and ignores anything else", () => {
    expect(parseView({})).toEqual({ status: "all", range: 14, done: undefined });
    expect(parseView({ status: "posted", range: "30", done: "disconnected" })).toEqual({
      status: "posted",
      range: 30,
      done: "disconnected",
    });
    expect(parseView({ status: "__proto__", range: "999", done: "x" })).toEqual({
      status: "all",
      range: 14,
      done: undefined,
    });
    expect(parseView({ status: ["posted", "skipped"] }).status).toBe("all");
  });

  it("builds links that keep the other setting and drop defaults", () => {
    const view = parseView({ status: "skipped", range: "30" });
    expect(dashboardHref(view, { range: 14 })).toBe("/dashboard?status=skipped");
    expect(dashboardHref(view, { status: "all" })).toBe("/dashboard?range=30");
    expect(dashboardHref(parseView({}), {})).toBe("/dashboard");
  });

  it("groups statuses under the list filters", () => {
    expect(filterOf("opened_x")).toBe("opened");
    expect(filterOf("copied_ig")).toBe("opened");
    expect(filterOf("posted")).toBe("posted");
    expect(filterOf("waiting")).toBe("waiting");
    expect(percent(1, 3)).toBe(33);
    expect(percent(5, 0)).toBe(0);
  });
});

describe("daily series", () => {
  it("fills every UTC day with zeros and counts ideas and posted", () => {
    const series = dailySeries(
      [
        { day: "2026-12-21", status: "posted", n: 2 },
        { day: "2026-12-21", status: "shown", n: 1 },
        { day: "2026-12-08", status: "killed", n: 4 },
        { day: "2026-11-01", status: "posted", n: 9 }, // outside the window
      ],
      NOW,
      14,
    );
    expect(series).toHaveLength(14);
    expect(series[0]).toEqual({ date: "2026-12-08", ideas: 4, posted: 0 });
    expect(series.at(-1)).toEqual({ date: "2026-12-21", ideas: 3, posted: 2 });
    expect(series.reduce((n, d) => n + d.ideas, 0)).toBe(7);
    const week = lastDays(series, 7);
    expect(week).toMatchObject({ ideas: 3, posted: 2, max: 3 });
    expect(week.series).toHaveLength(7);
  });
});

function fixture(over: Partial<DashboardData> = {}): DashboardData {
  const idea = (id: string, status: DashboardData["ideas"][number]["status"], posted = false) => ({
    id,
    createdAt: new Date(NOW.getTime() - 3_600_000),
    xText: `X text ${id}`,
    igCaption: `IG caption ${id}`,
    trend: "slow mornings",
    status,
    result: posted
      ? {
          platform: "x" as const,
          url: `https://x.com/fake/status/${id}`,
          metrics: { likes: 1200, comments: 34, shares: 0, views: null },
          vsUsual: 2.4,
        }
      : null,
  });
  return {
    creator: { xHandle: "fake_creator", igHandle: null, keyHint: "abcd", since: NOW },
    claude: { connected: true, clientName: "Claude", lastSeen: NOW },
    totals: { ideas: 3, waiting: 1, opened_x: 0, copied_ig: 0, posted: 1, skipped: 1 },
    ideas: [idea("a", "posted", true), idea("b", "waiting"), idea("c", "skipped")],
    voice: null,
    rules: { active: ["Short first lines"], proposed: [] },
    monid: { runs: 2, spentUsd: 0.0123, lastRun: NOW },
    postsTracked: 9,
    daily: dailySeries([{ day: "2026-12-21", status: "posted", n: 1 }], NOW),
    ...over,
  };
}

const render = (data: DashboardData, query = {}) =>
  renderToStaticMarkup(
    createElement(DashboardView, {
      data,
      account: { name: "Fake Creator", username: "@fake_creator" },
      query,
    }),
  );

describe("DashboardView", () => {
  it("greets the creator and links every Ask June prompt to their own Claude", () => {
    const html = render(fixture());
    expect(html).toContain("Welcome back, Fake Creator");
    expect(html.match(/href="https:\/\/claude\.ai\/new\?q=June/g)?.length).toBe(5); // 4 + top bar
    expect(html).toContain('href="claude://claude.ai/new?q=');
    expect(html).toContain('action="/auth/sign-out"');
    expect(html).toContain('action="/dashboard/disconnect"');
    expect(html).toContain('href="/dashboard/settings"');
    expect(html).toContain("2.4× your usual");
  });

  it("filters the list by status and keeps the chart range in the links", () => {
    const html = render(fixture(), { status: "posted", range: "30" });
    expect(html).toContain("X text a");
    expect(html).not.toContain("X text b");
    expect(html).toContain('href="/dashboard?range=30&amp;status=skipped#ideas"');
    expect(html).toMatch(/aria-current="true"[^>]*>30 days/);
  });

  it("shows one clear first step to a creator with no ideas", () => {
    const html = render(
      fixture({
        ideas: [],
        totals: { ideas: 0, waiting: 0, opened_x: 0, copied_ig: 0, posted: 0, skipped: 0 },
        claude: { connected: false, clientName: null, lastSeen: null },
      }),
    );
    expect(html).toContain("Your first idea is one message away.");
    expect(html).toContain("Add June to Claude");
    expect(html).toContain('href="https://claude.ai/new?q=Hi%20June');
    expect(html).not.toContain("Ideas per day");
  });

  it("uses no emoji anywhere", () => {
    expect(render(fixture())).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});
