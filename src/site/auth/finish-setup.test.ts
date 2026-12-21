import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FinishSetup } from "./FinishSetup";

// The About-you questions are hidden until "I'm just starting" is ticked. A required field
// that is hidden blocks the browser's submit with no message, so Continue would do nothing.
describe("Finish setup form", () => {
  const setupForm = (mode?: "settings"): string => {
    const html = renderToStaticMarkup(
      createElement(FinishSetup, { name: "Mia", mode: mode ?? "setup" }),
    );
    const start = html.indexOf('action="/auth/setup"');
    expect(start).toBeGreaterThan(-1);
    return html.slice(start, html.indexOf("</form>", start));
  };

  it("has no required fields, so Continue always submits", () => {
    expect(setupForm()).not.toMatch(/\srequired(=|\s|>)/);
  });

  it("has no required fields in Settings either", () => {
    expect(setupForm("settings")).not.toMatch(/\srequired(=|\s|>)/);
  });
});
