// Landing and privacy screenshots. Run in the Playwright image, sharing the network of a container
// that serves June on :3000 (see tests/visual/README.md):
//
//   docker run --rm --init --ipc=host --network container:<dev container> \
//     -v "$PWD":/app:ro -v "$OUT":/out -v june-playwright:/pw -w /app \
//     mcr.microsoft.com/playwright:v1.66.1-noble node tests/visual/landing/shoot.mjs
//
// Writes hero-*.png (first screen), full-*.png (whole page) and privacy-*.png to /out.
import { createRequire } from "node:module";

const require = createRequire("/pw/noop.js");
const { chromium } = require("playwright");
const base = process.env.BASE_URL ?? "http://localhost:3000";
const browser = await chromium.launch();
const problems = [];

for (const [w, theme] of [
  [1280, "light"],
  [1280, "dark"],
  [390, "light"],
  [390, "dark"],
]) {
  const phone = w < 500;
  const ctx = await browser.newContext({
    viewport: { width: w, height: phone ? 844 : 900 },
    deviceScaleFactor: 2,
    colorScheme: theme,
    isMobile: phone,
    hasTouch: phone,
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => problems.push(`${w}-${theme}: ${e.message}`));
  p.on("console", (m) => {
    if (m.type() === "error") problems.push(`${w}-${theme}: console ${m.text()}`);
  });

  await p.goto(`${base}/`, { waitUntil: "networkidle" });
  await p.waitForTimeout(800);
  // Nothing may scroll sideways on a phone.
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (overflow > 0) problems.push(`${w}-${theme}: page overflows by ${overflow}px`);
  await p.screenshot({ path: `/out/hero-${w}-${theme}.png` });
  await p.screenshot({ path: `/out/full-${w}-${theme}.png`, fullPage: true });

  await p.goto(`${base}/privacy`, { waitUntil: "networkidle" });
  await p.waitForTimeout(400);
  await p.screenshot({ path: `/out/privacy-${w}-${theme}.png`, fullPage: true });
  await ctx.close();
}

// The Open Graph image, as link previews show it.
const og = await browser.newPage({ viewport: { width: 1200, height: 630 } });
const res = await og.goto(`${base}/opengraph-image`);
if (!res?.ok()) problems.push(`opengraph-image: HTTP ${res?.status()}`);
else await og.screenshot({ path: "/out/og.png" });

console.log(problems.length ? problems.join("\n") : "no page errors");
await browser.close();
