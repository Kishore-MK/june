/**
 * Drives the harness with Playwright: screenshots of the June card at 390 and 720 px, light and
 * dark, then after the creator's taps, plus loading / error / long-text states. Screenshots are
 * cropped to the card iframe (no harness chrome). Also checks what a screenshot can't show: the
 * bridge messages each tap fires, the X intent text, the link allowlist, tap target sizes, inner
 * scrollbars, console errors and CSP violations. Writes PNGs and report.json to OUT.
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
// Which groups of flows to run (comma list): interactions, reel, profile, formats, stills. All
// when empty. ONLY still filters the shots inside them.
const FLOWS = new Set((process.env.FLOWS ?? "").split(",").filter(Boolean));
const runs = (flow) => FLOWS.size === 0 || FLOWS.has(flow);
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

async function openCard({ theme, w, scenario = "rule", vars = "claude", tag, reducedMotion }) {
  const mobile = w < 500;
  const context = await browser.newContext({
    viewport: { width: mobile ? w : w + 80, height: 900 },
    deviceScaleFactor: 2,
    hasTouch: mobile,
    isMobile: mobile,
    colorScheme: theme,
    reducedMotion: reducedMotion ?? "no-preference",
    permissions: ["clipboard-read", "clipboard-write"],
  });
  // Higgsfield's media host, offline: plain monochrome slides for the made-images scenario.
  await context.route("https://cdn.higgsfield.ai/harness/*.svg", (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: slideSvg(route.request().url()) }),
  );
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
  else if (scenario === "profile") await inner.locator(".jn-profile").first().waitFor();
  else if (scenario.startsWith("picker")) await inner.locator(".jn-picker").first().waitFor();
  else await inner.locator(".jn-idea").first().waitFor();
  // Made images: wait until every thumbnail has loaded (the route below serves them).
  await inner
    .locator(".jn-thumb img")
    .evaluateAll((imgs) =>
      Promise.all(
        imgs.map((img) =>
          img.complete ? null : new Promise((r) => img.addEventListener("load", r, { once: true })),
        ),
      ),
    );
  await settle(page);
  return { context, page, inner, consoleErrors, tag: tag ?? `${theme}-${w}` };
}

/** A 4:5 placeholder slide: a big number and a few grey lines, like a carousel page. */
function slideSvg(url) {
  const n = url.match(/slide-(\d+)/)?.[1] ?? "1";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000"><rect width="800" height="1000" fill="#f4f1ea"/><text x="64" y="220" font-family="Helvetica, Arial, sans-serif" font-size="180" font-weight="700" fill="#141413">${n}</text><rect x="64" y="300" width="560" height="36" rx="6" fill="#141413"/><rect x="64" y="360" width="420" height="36" rx="6" fill="#141413"/><rect x="64" y="460" width="672" height="16" rx="4" fill="#b8b2a6"/><rect x="64" y="496" width="600" height="16" rx="4" fill="#b8b2a6"/><rect x="64" y="532" width="640" height="16" rx="4" fill="#b8b2a6"/><circle cx="400" cy="780" r="120" fill="none" stroke="#141413" stroke-width="10"/></svg>`;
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

/** The card's box in page pixels, measured before a fast capture. */
async function cardBox(page) {
  return page.locator("#card").evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height, scale: 2 };
  });
}

/** Mid-animation frame: a raw CDP capture of the card box, no Playwright waits. */
async function shotNow(card, name, box) {
  const full = `${card.tag}-${name}`;
  if (ONLY && !full.includes(ONLY)) return;
  const file = join(OUT, `${full}.png`);
  const cdp = await card.page.context().newCDPSession(card.page);
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png", clip: box });
  writeFileSync(file, Buffer.from(data, "base64"));
  await cdp.detach();
  report.shots.push(file);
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
  // Only the card: the outer iframe the host draws it in.
  await page.locator("#card").screenshot({ path: file });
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

/** Ideas still in the deck (a skipped idea flies out, then leaves the DOM). */
const idea = (inner, n) => inner.locator("article.jn-idea:not(.is-gone)").nth(n);

async function interactions(theme, w) {
  const card = await openCard({ theme, w });
  const { page, inner } = card;
  await shot(card, "01-default");
  await inspect(card, `${card.tag} default`);
  const slides = await inner.locator(".jn-deck__slide").count();
  check(`${card.tag}: deck shows 3 slides`, slides === 3, slides);
  check(
    `${card.tag}: deck says 1 of 3`,
    (await inner.locator(".jn-deck__count").textContent()) === "1 of 3",
  );

  // Instagram tab on idea 1.
  await idea(inner, 0)
    .getByRole("tab", { name: /Instagram/ })
    .click();
  await settle(page, 300);
  await shot(card, "02-ig-tab");

  // Copy for Instagram: copies, then opens instagram.com.
  await idea(inner, 0)
    .getByRole("button", { name: /Copy for Instagram/ })
    .click();
  await settle(page, 500);
  await shot(card, "03-copied");
  const marks1 = await entries(page, "tools/call");
  check(
    `${card.tag}: Copy for Instagram calls june_mark copied_ig`,
    marks1.some((e) => e.detail.name === "june_mark" && e.detail.arguments?.action === "copied_ig"),
  );
  const igLinks = await entries(page, "ui/open-link");
  check(
    `${card.tag}: Copy for Instagram opens instagram.com`,
    igLinks[0]?.detail?.url === "https://www.instagram.com/",
    igLinks.map((e) => e.detail?.url),
  );

  // Post on X: open-link with the X text prefilled.
  await idea(inner, 0).getByRole("tab", { name: "X" }).click();
  await idea(inner, 0)
    .getByRole("button", { name: /^Post on/ })
    .click();
  await settle(page, 500);
  await shot(card, "04-posted");
  const links = await entries(page, "ui/open-link");
  const xText = await idea(inner, 0).locator(".jn-post__text").first().textContent();
  const url = links[1]?.detail?.url ?? "";
  let prefilled = "";
  try {
    prefilled = new URL(url).searchParams.get("text") ?? "";
  } catch {}
  check(
    `${card.tag}: Post on X sends ui/open-link to the x.com intent`,
    url.startsWith("https://x.com/intent/tweet?text="),
    url.slice(0, 80),
  );
  check(`${card.tag}: X intent text matches the draft`, prefilled === xText, {
    prefilled: prefilled.slice(0, 60),
    xText: xText?.slice(0, 60),
  });

  // Keep it on the rule.
  await inner.getByRole("button", { name: /^Keep it/ }).click();
  await sleep(120);
  await shot(card, "05a-rule-saving");
  await settle(page, 600);
  await shot(card, "05-rule-kept");
  const calls = await entries(page, "tools/call");
  check(
    `${card.tag}: Keep it calls june_remember accept`,
    calls.some(
      (e) => e.detail.name === "june_remember" && e.detail.arguments?.decision === "accept",
    ),
  );

  // Arrow keys move the deck.
  await inner.locator(".jn-deck__track").focus();
  await page.keyboard.press("ArrowRight");
  await settle(page, 600);
  check(
    `${card.tag}: ArrowRight shows idea 2`,
    (await inner.locator(".jn-deck__count").textContent()) === "2 of 3",
    await inner.locator(".jn-deck__count").textContent(),
  );
  await shot(card, "06-deck-next");

  // Spicier on idea 2: shimmer, and the message asks for just the rewritten idea.
  await idea(inner, 1)
    .getByRole("button", { name: /Spicier/ })
    .click();
  await settle(page, 400);
  await shot(card, "07-rewriting");
  const msgs = await entries(page, "ui/message");
  check(
    `${card.tag}: Spicier asks Claude to show only the rewritten idea`,
    msgs.some((e) => /spicier[\s\S]*only the rewritten idea/i.test(JSON.stringify(e.detail))),
    msgs.map((e) => e.detail?.content?.[0]?.text?.slice(0, 120)),
  );

  // Skip idea 2: fly out (mid-animation), then the deck advances with a "Skipped" toast.
  const skip2 = idea(inner, 1).getByRole("button", { name: /Skip this idea/ });
  await skip2.scrollIntoViewIfNeeded();
  const box = await cardBox(page);
  await skip2.click();
  await sleep(40);
  await shotNow(card, "08a-skipping", box);
  await sleep(350);
  await shot(card, "08-skipped");
  check(`${card.tag}: Skip shows a toast`, (await inner.locator(".jn-toast").count()) === 1);
  check(
    `${card.tag}: Skip leaves 2 slides`,
    (await inner.locator(".jn-deck__slide").count()) === 2,
    await inner.locator(".jn-deck__slide").count(),
  );
  await settle(page, 1800);
  await inspect(card, `${card.tag} after skip`);
  const ctx = await entries(page, "ui/update-model-context");
  check(`${card.tag}: taps update model context`, ctx.length > 0, ctx.length);

  // Skip the rest: all clear, then ask for new ideas.
  await idea(inner, 0)
    .getByRole("button", { name: /Skip this idea/ })
    .click();
  await sleep(500);
  await idea(inner, 0)
    .getByRole("button", { name: /Skip this idea/ })
    .click();
  await settle(page, 900);
  await shot(card, "09-all-clear");
  await inspect(card, `${card.tag} all clear`);
  const fresh = inner.getByRole("button", { name: /Get 3 new ideas/i });
  if (await fresh.count()) {
    await fresh.click();
    await sleep(300);
    const after = await entries(page, "ui/message");
    check(`${card.tag}: Get 3 new ideas sends ui/message`, after.length > msgs.length);
  } else check(`${card.tag}: all clear shows a Get 3 new ideas button`, false);

  check(
    `${card.tag}: no console errors or CSP violations`,
    card.consoleErrors.length === 0,
    card.consoleErrors,
  );
  await card.context.close();
}

/**
 * The X preview and the Reel flow: the post shown in full with N/280, the Reel plan on the
 * Instagram tab, Make this Reel → cost → Make it → making, and Watch Reel once a video is saved.
 */
async function reelFlow(theme, w) {
  const card = await openCard({ theme, w, scenario: "reel" });
  const { page, inner } = card;
  const first = idea(inner, 0);
  const preview = await first.locator(".jn-post__text").textContent();
  const count = await first.locator(".jn-post__foot .jn-count").textContent();
  check(
    `${card.tag}: X preview shows the whole post`,
    (preview ?? "").length > 150,
    preview?.length,
  );
  check(`${card.tag}: X preview shows N/280`, /^\d+\/280$/.test(count ?? ""), count);
  check(
    `${card.tag}: X preview says it is exactly what will be posted`,
    (await first.getByText("This is exactly what will be posted").count()) === 1,
  );
  // One idea at a time: the second slide is fully outside the card.
  const peek = await page.evaluate(() => {
    const f = [...document.querySelectorAll("iframe")][0];
    return f ? f.getBoundingClientRect().width : 0;
  });
  const second = await inner.locator(".jn-deck__slide").nth(1).boundingBox();
  const root = await inner.locator(".jn-root").boundingBox();
  check(
    `${card.tag}: the next idea doesn't peek in`,
    !second || !root || second.x >= root.x + root.width - 1,
    { second: second?.x, edge: root ? root.x + root.width : null, peek },
  );
  await shot(card, "reel-01-x-preview");
  await inspect(card, `${card.tag} X preview`);

  await first.getByRole("tab", { name: /Instagram/ }).click();
  await settle(page, 300);
  check(
    `${card.tag}: Reel plan shows the hook`,
    (await first.locator(".jn-reel__hook").count()) === 1,
  );
  check(
    `${card.tag}: Reel plan shows A-roll and Film/AI B-roll`,
    (await first.getByText("A-roll · say this").count()) === 1 &&
      (await first.locator(".jn-tag", { hasText: "AI" }).count()) === 2 &&
      (await first.locator(".jn-tag", { hasText: "Film" }).count()) === 1,
  );
  await shot(card, "reel-02-plan");
  await inspect(card, `${card.tag} Reel plan`);

  await first.getByRole("button", { name: /^Make this Reel/ }).click();
  await first.getByRole("button", { name: /^Make it/ }).waitFor({ timeout: 3000 });
  await settle(page, 300);
  check(
    `${card.tag}: cost step says the credits`,
    (await first.getByText(/Uses about 12 Higgsfield credits/).count()) === 1,
  );
  await shot(card, "reel-03-cost");
  await inspect(card, `${card.tag} Reel cost`);

  await first.getByRole("button", { name: /^Make it/ }).click();
  await first.getByText(/Making your Reel/).waitFor({ timeout: 3000 });
  await settle(page, 300);
  await shot(card, "reel-04-making");
  const calls = (await entries(page, "tools/call")).map((e) => [e.detail.name, e.detail.arguments]);
  check(
    `${card.tag}: Make this Reel asks for the cost, then starts the job`,
    calls[0]?.[0] === "june_make_reel" &&
      calls[0]?.[1]?.confirm === false &&
      calls[1]?.[0] === "june_make_reel" &&
      calls[1]?.[1]?.confirm === true,
    calls,
  );
  const messages = await entries(page, "ui/message");
  check(`${card.tag}: Make this Reel sends no chat message`, messages.length === 0, messages);
  check(
    `${card.tag} reel: no console errors or CSP violations`,
    card.consoleErrors.length === 0,
    card.consoleErrors,
  );
  await card.context.close();

  const done = await openCard({ theme, w, scenario: "reeldone" });
  await idea(done.inner, 0)
    .getByRole("tab", { name: /Instagram/ })
    .click();
  await settle(done.page, 300);
  await idea(done.inner, 0)
    .getByRole("button", { name: /^Watch Reel/ })
    .click();
  await settle(done.page, 400);
  const opened = await entries(done.page, "ui/open-link");
  check(
    `${done.tag}: Watch Reel opens the saved video`,
    opened[0]?.detail?.url === "https://cdn.higgsfield.ai/harness/rosetta.mp4",
    opened.map((e) => e.detail?.url),
  );
  await shot(done, "reel-05-watch");
  await inspect(done, `${done.tag} Watch Reel`);
  await done.context.close();
}

/** "What June learned about you": read, Looks right, Edit, Save. */
async function profileFlow(theme, w) {
  const card = await openCard({ theme, w, scenario: "profile" });
  const { page, inner } = card;
  const section = inner.locator("section.jn-profile");
  check(
    `${card.tag}: profile card titled "What June learned about you"`,
    (await section.getByText("What June learned about you").count()) === 1,
  );
  check(
    `${card.tag}: six profile rows`,
    (await section.locator(".jn-prow").count()) === 6,
    await section.locator(".jn-prow").count(),
  );
  check(
    `${card.tag}: evidence shown under answers`,
    (await section.getByText("14 of your last 20 posts").count()) === 1,
  );
  check(
    `${card.tag}: one black element (Looks right)`,
    (await inner.locator(".jn-btn--primary").count()) === 1,
  );
  await shot(card, "profile-01-read");
  await inspect(card, `${card.tag} profile read`);

  await section.getByRole("button", { name: "Edit" }).click();
  await settle(page, 300);
  await shot(card, "profile-02-edit");
  await inspect(card, `${card.tag} profile edit`);
  await section.getByRole("button", { name: "Nerdy" }).click();
  await section.getByRole("button", { name: "Both" }).click();
  await section.getByRole("button", { name: "Save" }).click();
  await settle(page, 700);
  const calls = (await entries(page, "tools/call")).filter(
    (e) => e.detail?.name === "june_profile_save",
  );
  const sent = calls[0]?.detail?.arguments?.answers;
  check(
    `${card.tag}: Save calls june_profile_save with the edits`,
    calls.length === 1 && sent?.mainPlatform === "both" && sent?.tone?.includes("nerdy"),
    sent,
  );
  check(
    `${card.tag}: evidence drops on fields the creator changed`,
    (await section.getByText("Your Reels get 4x").count()) === 0 &&
      (await section.getByText("14 of your last 20 posts").count()) === 1,
  );
  check(
    `${card.tag}: saved state`,
    (await section.getByText("Saved. June will use this.").count()) === 1,
  );
  await shot(card, "profile-03-saved");
  check(
    `${card.tag} profile: no console errors or CSP violations`,
    card.consoleErrors.length === 0,
    card.consoleErrors,
  );
  await card.context.close();

  const quick = await openCard({ theme, w, scenario: "profile" });
  await quick.inner.getByRole("button", { name: "Looks right" }).click();
  await settle(quick.page, 700);
  const ok = (await entries(quick.page, "tools/call")).filter(
    (e) => e.detail?.name === "june_profile_save",
  );
  check(
    `${quick.tag}: Looks right saves the profile as shown`,
    ok.length === 1 && ok[0]?.detail?.arguments?.answers?.mainPlatform === "instagram",
    ok.map((e) => e.detail?.arguments),
  );
  await quick.context.close();
}

/**
 * Content formats (plans/13): the picker (and its default offer after a tap), a demo for X, a
 * podcast clip for both platforms, a diagram, a carousel and made images. Stills at the given
 * theme and width, plus what a tap sends.
 */
async function formatFlow(theme, w) {
  for (const scenario of ["picker", "demox", "podcastboth", "diagram", "carousel", "madeimages"]) {
    await still({ theme, w, scenario }, scenario);
  }

  // The picker tap: june_format records the pick, the chat gets "Let's make a demo video.", and
  // the default offer shows because the last two picks were demo videos.
  const offer = await openCard({ theme, w, scenario: "pickeroffer" });
  check(
    `${offer.tag}: an X creator's picker offers Text post`,
    (await offer.inner.getByText("Text post").count()) === 1,
  );
  await offer.inner.locator(".jn-pick.is-suggested").click();
  await offer.inner.getByText(/your default\?/).waitFor({ timeout: 3000 });
  await settle(offer.page, 300);
  const formatCalls = (await entries(offer.page, "tools/call")).filter(
    (e) => e.detail?.name === "june_format",
  );
  check(
    `${offer.tag}: a pick calls june_format`,
    formatCalls[0]?.detail?.arguments?.pick === "demo_video",
    formatCalls.map((e) => e.detail?.arguments),
  );
  const said = (await entries(offer.page, "ui/message")).map((e) => e.detail?.content?.[0]?.text);
  check(`${offer.tag}: a pick tells Claude`, said[0] === "Let's make a demo video.", said);
  await shot(offer, "pickeroffer");
  await inspect(offer, `${offer.tag} pickeroffer`);
  check(
    `${offer.tag} pickeroffer: no console errors or CSP violations`,
    offer.consoleErrors.length === 0,
    offer.consoleErrors,
  );
  await offer.context.close();

  // Make on a demo: the cost first, for X in X's frame.
  const demo = await openCard({ theme, w, scenario: "demox" });
  await demo.inner.getByRole("button", { name: /^Make for X · 16:9/ }).click();
  await demo.inner.getByRole("button", { name: /^Make it/ }).waitFor({ timeout: 3000 });
  await settle(demo.page, 300);
  const makes = (await entries(demo.page, "tools/call")).filter(
    (e) => e.detail?.name === "june_make",
  );
  check(
    `${demo.tag}: Make asks june_make for the X cost first`,
    makes[0]?.detail?.arguments?.platform === "x" && makes[0]?.detail?.arguments?.confirm === false,
    makes.map((e) => e.detail?.arguments),
  );
  await shot(demo, "demox-cost");
  await inspect(demo, `${demo.tag} demox cost`);
  await demo.context.close();

  // A podcast clip on the Instagram tab: the 9:16 frame and the AI label hint.
  const pod = await openCard({ theme, w, scenario: "podcastboth" });
  await idea(pod.inner, 0)
    .getByRole("tab", { name: /Instagram/ })
    .click();
  await settle(pod.page, 300);
  check(
    `${pod.tag}: Instagram tab offers Make for Instagram · 9:16`,
    (await pod.inner.getByRole("button", { name: /^Make for Instagram · 9:16/ }).count()) === 1,
  );
  check(
    `${pod.tag}: Instagram tab shows the AI label hint`,
    (await pod.inner.getByText("Label it as AI on Instagram if it looks real.").count()) === 1,
  );
  await shot(pod, "podcastboth-ig");
  await inspect(pod, `${pod.tag} podcastboth ig`);

  // Frame chips: Change opens the choices; a choice saves through june_format.
  await idea(pod.inner, 0).getByRole("button", { name: "Change the X frame" }).click();
  await settle(pod.page, 300);
  await shot(pod, "podcastboth-frame");
  await inspect(pod, `${pod.tag} frame edit`);
  await idea(pod.inner, 0).getByRole("button", { name: "1080p" }).click();
  await settle(pod.page, 500);
  const frames = (await entries(pod.page, "tools/call")).filter(
    (e) => e.detail?.name === "june_format",
  );
  check(
    `${pod.tag}: a frame choice saves through june_format`,
    frames[0]?.detail?.arguments?.frame?.resolution === "1080p" &&
      frames[0]?.detail?.arguments?.frame?.platform === "x",
    frames.map((e) => e.detail?.arguments),
  );
  check(
    `${pod.tag} formats: no console errors or CSP violations`,
    pod.consoleErrors.length === 0,
    pod.consoleErrors,
  );
  await pod.context.close();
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
  await idea(card.inner, 0)
    .getByRole("tab", { name: /Instagram/ })
    .click();
  await idea(card.inner, 0)
    .getByRole("button", { name: /Copy for Instagram/ })
    .click();
  await settle(card.page, 400);
  const box = card.inner.locator(".jn-copybox__area");
  check(`${card.tag}: blocked clipboard shows the select-all box`, (await box.count()) === 1);
  const opened = await entries(card.page, "ui/open-link");
  check(`${card.tag}: blocked clipboard does not open Instagram`, opened.length === 0, opened);
  await shot(card, "copy-fallback");
  await inspect(card, `${card.tag} copy fallback`);
  await card.context.close();
}

try {
  if (runs("interactions")) {
    for (const theme of ["light", "dark"]) {
      for (const w of [390, 720]) await interactions(theme, w);
    }
    await copyFallback("light", 390);
  }
  if (runs("reel")) {
    await reelFlow("light", 390);
    await reelFlow("dark", 390);
    await reelFlow("light", 720);
  }
  if (runs("profile")) {
    await profileFlow("light", 390);
    await profileFlow("dark", 390);
    await profileFlow("light", 720);
  }
  if (runs("formats")) {
    await formatFlow("light", 390);
    await formatFlow("dark", 720);
  }
  if (runs("stills")) await stills();
} finally {
  await browser.close();
  server.close();
}

async function stills() {
  await still({ theme: "light", w: 390, scenario: "norule" }, "norule");
  await still({ theme: "dark", w: 720, scenario: "xonly" }, "xonly");
  await still({ theme: "light", w: 390, scenario: "xonly" }, "xonly");
  await still({ theme: "dark", w: 390, scenario: "long" }, "long");
  await still({ theme: "light", w: 720, scenario: "long" }, "long");
  await still({ theme: "light", w: 390, scenario: "waiting" }, "waiting");
  await still({ theme: "dark", w: 390, scenario: "loading" }, "loading");
  await still({ theme: "dark", w: 720, scenario: "loading" }, "loading");
  await still({ theme: "light", w: 390, scenario: "error" }, "error");
  await still({ theme: "dark", w: 390, scenario: "error" }, "error");
  // Claude mobile is about 360 px wide.
  await still({ theme: "light", w: 360 }, "default");
  await still({ theme: "dark", w: 360 }, "default");
  await still({ theme: "light", w: 360, scenario: "long" }, "long");
  await still({ theme: "light", w: 390, vars: "none", tag: "light-390-novars" }, "default");
  await still({ theme: "light", w: 390, reducedMotion: "reduce", tag: "light-390-rm" }, "default");
}

writeFileSync(join(OUT, "report.json"), JSON.stringify(report, null, 2));
const failed = report.checks.filter((c) => !c.ok);
console.log(`shots: ${report.shots.length} in ${OUT}`);
console.log(`checks: ${report.checks.length - failed.length}/${report.checks.length} passed`);
for (const p of report.problems) console.log(`  ✗ ${p.slice(0, 400)}`);
process.exitCode = failed.length ? 1 : 0;
