/**
 * Drives the harness with Playwright: screenshots of the June card at 390 and 720 px, light and
 * dark, then after the creator's taps, plus loading / error / long-text states. Also checks what
 * a screenshot can't show: the bridge messages each tap fires, the X intent text, tap target
 * sizes, inner scrollbars, console errors and CSP violations. Writes PNGs and report.json to OUT.
 *
 * Runs inside mcr.microsoft.com/playwright (see run.sh). PW_DIR is where `playwright` is installed.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { startServer } from "./serve.mjs";

const require = createRequire(join(process.env.PW_DIR ?? process.cwd(), "noop.js"));
const { chromium } = require("playwright");

const OUT = process.env.OUT ?? new URL("./out/", import.meta.url).pathname;
const ONLY = process.env.ONLY ?? ""; // substring filter on shot names
mkdirSync(OUT, { recursive: true });

const server = await startServer(8080);
const BASE = "http://localhost:8080";
// Cross-origin iframes stay cross-origin (postMessage origin checks still apply); keeping them
// in one process only makes screenshots of the nested card reliable.
const browser = await chromium.launch({
  args: ["--disable-features=IsolateOrigins,site-per-process"],
});
const report = { shots: [], checks: [], problems: [] };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function check(name, ok, detail) {
  report.checks.push({ name, ok, ...(detail === undefined ? {} : { detail }) });
  if (!ok)
    report.problems.push(`${name}${detail === undefined ? "" : `: ${JSON.stringify(detail)}`}`);
}

async function openCard({ theme, w, scenario = "rule", vars = "claude", tag }) {
  const mobile = w < 500;
  const context = await browser.newContext({
    viewport: { width: mobile ? w : w + 80, height: 900 },
    deviceScaleFactor: 2,
    hasTouch: mobile,
    colorScheme: theme,
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (m) => {
    // Resource 404s are reported below with their URL (the harness font 404s on purpose).
    if (/Failed to load resource/.test(m.text())) return;
    if (m.type() === "error" || /Content Security Policy/i.test(m.text())) {
      consoleErrors.push(m.text().slice(0, 300));
    }
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && !r.url().includes("harness-missing")) {
      consoleErrors.push(`${r.status()} ${r.url()}`);
    }
  });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${String(e).slice(0, 300)}`));
  const params = new URLSearchParams({ theme, w: String(w), scenario, vars });
  if (mobile) params.set("mobile", "1");
  await page.goto(`${BASE}/?${params}`);
  await page.waitForFunction(() => window.__harness?.initialized === true, null, {
    timeout: 15000,
  });
  const inner = page.frameLocator("#card").frameLocator("iframe");
  if (scenario === "error") await inner.locator(".jn-error").waitFor();
  else if (scenario === "waiting" || scenario === "loading") await sleep(600);
  else await inner.locator(".jn-idea").first().waitFor();
  await settle(page);
  return { context, page, inner, consoleErrors, tag: tag ?? `${theme}-${w}` };
}

/** Waits for the card height (size-changed) to stop moving and entrance animations to finish. */
async function settle(page, ms = 700) {
  let last = -1;
  for (let i = 0; i < 30; i++) {
    await sleep(120);
    const h = await page.evaluate(() => window.__harness.lastSize?.height ?? 0);
    if (h === last) break;
    last = h;
  }
  await sleep(ms);
}

async function shot(card, name) {
  const full = `${card.tag}-${name}`;
  if (ONLY && !full.includes(ONLY)) return;
  const file = join(OUT, `${full}.png`);
  // A viewport as tall as the page instead of fullPage: full-page capture can drop iframe paint.
  const { page } = card;
  const height = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
  const size = page.viewportSize();
  if (size && size.height !== height) await page.setViewportSize({ width: size.width, height });
  await sleep(150);
  await page.screenshot({ path: file });
  report.shots.push(file);
}

function innerFrame(page) {
  return page.frames().find((f) => f.parentFrame() && f.parentFrame() !== page.mainFrame());
}

/** Measures what the creator can't see in a still: inner scroll, tap targets, overflow. */
async function inspect(card, label) {
  const frame = innerFrame(card.page);
  if (!frame) return check(`${label}: inner frame`, false);
  const m = await frame.evaluate(() => {
    const doc = document.documentElement;
    const small = [...document.querySelectorAll("button")]
      .filter((b) => b.offsetParent !== null && !b.closest(".is-gone"))
      .map((b) => {
        const r = b.getBoundingClientRect();
        return {
          text: (b.textContent || b.getAttribute("aria-label") || "").trim(),
          w: r.width,
          h: r.height,
        };
      })
      .filter((b) => b.h < 44 || b.w < 44);
    const overflow = [...document.querySelectorAll(".jn-root *")]
      .filter(
        (el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === "visible",
      )
      .slice(0, 5)
      .map((el) => el.className);
    return {
      scroll: doc.scrollHeight - window.innerHeight,
      hscroll: doc.scrollWidth - window.innerWidth,
      small,
      overflow,
      font: getComputedStyle(document.body).fontFamily,
    };
  });
  check(`${label}: no inner vertical scroll`, m.scroll <= 1, m.scroll);
  check(`${label}: no horizontal scroll`, m.hscroll <= 1, m.hscroll);
  check(`${label}: tap targets >= 44px`, m.small.length === 0, m.small);
  report.font = m.font;
  return m;
}

async function entries(page, kind) {
  return page.evaluate((k) => window.__harness.entries.filter((e) => e.kind === k), kind);
}

const idea = (inner, n) => inner.locator("article.jn-idea").nth(n);

async function interactions(theme, w) {
  const card = await openCard({ theme, w });
  const { page, inner } = card;
  await shot(card, "1-default");
  await inspect(card, `${card.tag} default`);

  // Instagram tab on idea 1.
  await idea(inner, 0)
    .getByRole("tab", { name: /IG caption|Instagram/ })
    .click();
  await settle(page, 300);
  await shot(card, "2-ig-tab");

  // Copy for IG.
  await idea(inner, 0)
    .getByRole("button", { name: /Copy for IG/ })
    .click();
  await settle(page, 500);
  await shot(card, "3-copied");
  const marks1 = await entries(page, "tools/call");
  check(
    `${card.tag}: Copy for IG calls june_mark copied_ig`,
    marks1.some((e) => e.detail.name === "june_mark" && e.detail.arguments?.action === "copied_ig"),
  );

  // Post on X: open-link with the X text prefilled.
  await idea(inner, 0).getByRole("tab", { name: /^X/ }).click();
  await idea(inner, 0)
    .getByRole("button", { name: /Post on X/ })
    .click();
  await settle(page, 500);
  const links = await entries(page, "ui/open-link");
  const xText = await idea(inner, 0).locator(".jn-post").first().textContent();
  const url = links[0]?.detail?.url ?? "";
  let prefilled = "";
  try {
    prefilled = new URL(url).searchParams.get("text") ?? "";
  } catch {}
  check(
    `${card.tag}: Post on X sends ui/open-link to x.com intent`,
    /^https:\/\/(x|twitter)\.com\/intent\/(tweet|post)\?/.test(url),
    url.slice(0, 80),
  );
  check(`${card.tag}: X intent text matches the draft`, prefilled === xText, {
    prefilled: prefilled.slice(0, 60),
    xText: xText?.slice(0, 60),
  });

  // The "more" row: Spicier on idea 2.
  await idea(inner, 1)
    .getByRole("button", { name: /Spicier/ })
    .click();
  await settle(page, 500);
  await shot(card, "4-more-spicier");
  const msgs = await entries(page, "ui/message");
  check(
    `${card.tag}: Spicier sends ui/message`,
    msgs.some((e) => /spicier/i.test(JSON.stringify(e.detail))),
    msgs.map((e) => e.detail?.content?.[0]?.text?.slice(0, 80)),
  );

  // Yes on the rule.
  await inner.getByRole("button", { name: /^Yes/ }).click();
  await sleep(120);
  await shot(card, "5a-rule-saving");
  await settle(page, 600);
  await shot(card, "5-rule-yes");
  const calls = await entries(page, "tools/call");
  check(
    `${card.tag}: Yes calls june_remember accept`,
    calls.some(
      (e) => e.detail.name === "june_remember" && e.detail.arguments?.decision === "accept",
    ),
  );

  // Kill idea 3.
  await idea(inner, 2)
    .getByRole("button", { name: /Remove this idea|Kill/ })
    .click();
  await settle(page, 700);
  await shot(card, "6-killed");
  await inspect(card, `${card.tag} after kill`);
  const ctx = await entries(page, "ui/update-model-context");
  check(`${card.tag}: taps update model context`, ctx.length > 0, ctx.length);

  // Kill the rest: all-clear state, then ask for fresh ideas.
  await idea(inner, 0)
    .getByRole("button", { name: /Remove this idea|Kill/ })
    .click();
  await idea(inner, 1)
    .getByRole("button", { name: /Remove this idea|Kill/ })
    .click();
  await settle(page, 800);
  await shot(card, "7-all-clear");
  await inspect(card, `${card.tag} all clear`);
  const fresh = inner.getByRole("button", { name: /fresh ideas/i });
  if (await fresh.count()) {
    await fresh.click();
    await sleep(300);
    const after = await entries(page, "ui/message");
    check(`${card.tag}: Get fresh ideas sends ui/message`, after.length > msgs.length);
  } else check(`${card.tag}: all-clear shows a fresh ideas button`, false);

  check(
    `${card.tag}: no console errors or CSP violations`,
    card.consoleErrors.length === 0,
    card.consoleErrors,
  );
  await card.context.close();
}

async function still(opts, name) {
  const card = await openCard(opts);
  await shot(card, name);
  if (opts.scenario !== "waiting" && opts.scenario !== "loading")
    await inspect(card, `${card.tag} ${name}`);
  check(
    `${card.tag} ${name}: no console errors or CSP violations`,
    card.consoleErrors.length === 0,
    card.consoleErrors,
  );
  await card.context.close();
}

/** Clipboard blocked (no API, execCommand fails): the card shows a select-all box instead. */
async function copyFallback(theme, w) {
  const card = await openCard({ theme, w, tag: `${theme}-${w}` });
  const frame = innerFrame(card.page);
  await frame?.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    document.execCommand = () => false;
  });
  await idea(card.inner, 1)
    .getByRole("button", { name: /Copy for IG/ })
    .click();
  await settle(card.page, 400);
  const box = card.inner.locator(".jn-copybox__area");
  check(`${card.tag}: blocked clipboard shows the select-all box`, (await box.count()) === 1);
  await shot(card, "copy-fallback");
  await inspect(card, `${card.tag} copy fallback`);
  await card.context.close();
}

try {
  for (const theme of ["light", "dark"]) {
    for (const w of [390, 720]) await interactions(theme, w);
  }
  await copyFallback("light", 390);
  await still({ theme: "light", w: 390, scenario: "norule" }, "norule");
  await still({ theme: "dark", w: 390, scenario: "long" }, "long");
  await still({ theme: "light", w: 720, scenario: "long" }, "long");
  await still({ theme: "light", w: 390, scenario: "waiting" }, "waiting");
  await still({ theme: "dark", w: 390, scenario: "loading" }, "loading");
  await still({ theme: "light", w: 390, scenario: "error" }, "error");
  await still({ theme: "dark", w: 390, vars: "none", tag: "dark-390-novars" }, "default");
  await still({ theme: "light", w: 390, vars: "none", tag: "light-390-novars" }, "default");
} finally {
  await browser.close();
  server.close();
}

writeFileSync(join(OUT, "report.json"), JSON.stringify(report, null, 2));
const failed = report.checks.filter((c) => !c.ok);
console.log(`shots: ${report.shots.length} in ${OUT}`);
console.log(`checks: ${report.checks.length - failed.length}/${report.checks.length} passed`);
for (const p of report.problems) console.log(`  ✗ ${p.slice(0, 400)}`);
process.exitCode = failed.length ? 1 : 0;
