// Landing section screenshots. Run in the Playwright image, sharing the network of a container that
// serves June on :3000 (see tests/visual/README.md); writes how-*.png, see-*.png and full-*.png to /out.
import { createRequire } from "node:module";

const require = createRequire("/pw/noop.js");
const { chromium } = require("playwright");
const browser = await chromium.launch();
const problems = [];
for (const [w, theme] of [
  [1280, "light"],
  [390, "light"],
  [1280, "dark"],
]) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: w < 500 ? 844 : 900 },
    deviceScaleFactor: 2,
    colorScheme: theme,
    isMobile: w < 500,
    hasTouch: w < 500,
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => problems.push(`${w}-${theme}: ${e.message}`));
  p.on("console", (m) => {
    if (m.type() === "error") problems.push(`${w}-${theme}: console ${m.text()}`);
  });
  await p.goto("http://localhost:3000/", { waitUntil: "networkidle" });
  await p.waitForTimeout(1200);
  const how = p.locator("#how").locator("xpath=..");
  await how.screenshot({ path: `/out/how-${w}-${theme}.png` });
  const see = p.locator("#see").locator("xpath=..");
  await see.screenshot({ path: `/out/see-${w}-${theme}.png` });
  if (w === 1280 && theme === "light")
    await p.screenshot({ path: `/out/full-${w}-${theme}.png`, fullPage: true });
  await ctx.close();
}
console.log(problems.length ? problems.join("\n") : "no page errors");
await browser.close();
