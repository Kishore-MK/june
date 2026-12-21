/**
 * A tiny MCP Apps host for looking at the June card in a real browser. It does what Claude does:
 * a sandbox proxy iframe on another origin (127.0.0.1 vs localhost) with a CSP header, the card
 * HTML written into an inner iframe, and an AppBridge over postMessage. Then it sends tool-input
 * and tool-result, answers june_mark / june_remember / june_make_reel / june_reel_status /
 * june_profile_save / june_format / june_make / june_make_status, and logs every request the card
 * makes.
 *
 * Query params: theme=light|dark, w=<px>, scenario=rule|norule|long|loading|waiting|error|reel|reeldone,
 * vars=claude|none (send host style variables or not), mobile=1 (platform mobile + touch).
 * Patterns follow ext-apps examples/basic-host (implementation.ts, sandbox.ts).
 */
import {
  AppBridge,
  buildAllowAttribute,
  type McpUiHostContext,
  type McpUiResourceCsp,
  type McpUiResourcePermissions,
  type McpUiStyles,
  PostMessageTransport,
} from "@modelcontextprotocol/ext-apps/app-bridge";
import { formatState, type Scenario, showInput, showResult } from "./fixtures";

const q = new URLSearchParams(location.search);
const theme = q.get("theme") === "dark" ? "dark" : "light";
const width = Number(q.get("w")) || 720;
const scenario = (q.get("scenario") ?? "rule") as Scenario;
const sendVars = q.get("vars") !== "none";
const mobile = q.get("mobile") === "1";

// What the card's resource declares (src/card/index.ts cardResourceMeta). Made images need
// Higgsfield's media host too (HIGGSFIELD_MEDIA_DOMAINS, src/reels/higgsfield.ts; the lead checks
// the live domain), so only that scenario adds it.
const csp: McpUiResourceCsp = {
  resourceDomains: [
    "https://assets.claude.ai",
    ...(scenario === "madeimages" ? ["https://cdn.higgsfield.ai"] : []),
  ],
};
const permissions: McpUiResourcePermissions = { clipboardWrite: {} };

/** Claude-like tokens (the card's own fallbacks mirror Claude's palette), as light-dark() pairs. */
const CLAUDE_VARS: Partial<McpUiStyles> = {
  "--color-background-primary": "light-dark(#ffffff, #30302e)",
  "--color-background-secondary": "light-dark(#f5f4ed, #262624)",
  "--color-background-inverse": "light-dark(#141413, #faf9f5)",
  "--color-text-primary": "light-dark(#141413, #faf9f5)",
  "--color-text-secondary": "light-dark(#3d3d3a, #c2c0b6)",
  "--color-text-tertiary": "light-dark(#73726c, #9c9a92)",
  "--color-text-inverse": "light-dark(#ffffff, #141413)",
  "--color-text-success": "light-dark(#265b19, #7ab948)",
  "--color-text-danger": "light-dark(#7f2c28, #ee8884)",
  "--color-background-success": "light-dark(#e9f1dc, #1b4614)",
  "--color-background-danger": "light-dark(#f7ecec, #602a28)",
  "--color-border-secondary": "light-dark(rgb(31 30 29 / 0.3), rgb(222 220 209 / 0.3))",
  "--color-border-tertiary": "light-dark(rgb(31 30 29 / 0.15), rgb(222 220 209 / 0.15))",
  "--color-ring-primary": "light-dark(rgb(20 20 19 / 0.7), rgb(250 249 245 / 0.7))",
  // Anthropic Sans first, as Claude sends it; the @font-face below points at a URL that does not
  // load here, so this also shows the card with system fonts.
  "--font-sans":
    '"Anthropic Sans", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
  "--font-weight-semibold": "600",
  "--font-text-sm-size": "14px",
  "--font-text-md-size": "16px",
  "--font-heading-lg-size": "20px",
  "--border-radius-xl": "12px",
  "--border-width-regular": "0.5px",
};
const FONTS_CSS =
  '@font-face{font-family:"Anthropic Sans";src:url("https://assets.claude.ai/fonts/harness-missing.woff2") format("woff2");font-display:swap}';

type LogEntry = { t: number; kind: string; detail: unknown };
const entries: LogEntry[] = [];
const started = performance.now();
const logList = document.getElementById("log") as HTMLOListElement;

function log(kind: string, detail: unknown) {
  entries.push({ t: Math.round(performance.now() - started), kind, detail });
  const li = document.createElement("li");
  li.dataset.kind = kind;
  const text = typeof detail === "string" ? detail : JSON.stringify(detail);
  li.textContent = `${kind}  ${text.length > 260 ? `${text.slice(0, 259)}…` : text}`;
  logList.append(li);
}

declare global {
  interface Window {
    __harness: {
      entries: LogEntry[];
      initialized: boolean;
      resultSent: boolean;
      lastSize: { width?: number; height?: number } | null;
      setTheme(t: "light" | "dark"): void;
    };
  }
}

const harness: Window["__harness"] = {
  entries,
  initialized: false,
  resultSent: false,
  lastSize: null,
  setTheme: () => {},
};
window.__harness = harness;

document.documentElement.dataset.theme = theme;
const frameBox = document.getElementById("frame") as HTMLDivElement;
frameBox.style.width = `${width}px`;
logList.style.maxWidth = `${width}px`;
(document.getElementById("bubble") as HTMLElement).style.maxWidth = `${width}px`;

const outer = document.createElement("iframe");
outer.id = "card";
outer.title = "June card";
outer.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
const allow = buildAllowAttribute(permissions);
if (allow) outer.setAttribute("allow", allow);
outer.style.height = "120px";
frameBox.append(outer);

const sandboxOrigin = `http://127.0.0.1:${location.port}`;
const sandboxUrl = new URL(`${sandboxOrigin}/sandbox.html`);
sandboxUrl.searchParams.set("csp", JSON.stringify(csp));

const proxyReady = new Promise<void>((resolve) => {
  const onMessage = (e: MessageEvent) => {
    if (
      e.source === outer.contentWindow &&
      e.data?.method === "ui/notifications/sandbox-proxy-ready"
    ) {
      window.removeEventListener("message", onMessage);
      resolve();
    }
  };
  window.addEventListener("message", onMessage);
});
outer.src = sandboxUrl.href;

let hostContext: McpUiHostContext = {
  theme,
  platform: mobile ? "mobile" : "web",
  displayMode: "inline",
  availableDisplayModes: ["inline", "fullscreen"],
  containerDimensions: { width, maxHeight: 6000 },
  locale: "en-US",
  deviceCapabilities: { touch: mobile, hover: !mobile },
  ...(sendVars
    ? { styles: { variables: CLAUDE_VARS as McpUiStyles, css: { fonts: FONTS_CSS } } }
    : {}),
};

const bridge = new AppBridge(
  null,
  { name: "June visual harness", version: "1.0.0" },
  {
    openLinks: {},
    serverTools: {},
    updateModelContext: { text: {} },
    message: { text: {} },
    logging: {},
  },
  { hostContext },
);

harness.setTheme = (t) => {
  document.documentElement.dataset.theme = t;
  hostContext = { ...hostContext, theme: t };
  bridge.setHostContext(hostContext);
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

bridge.oninitialized = () => {
  harness.initialized = true;
  log("ui/notifications/initialized", "");
  void play();
};
bridge.onmessage = async (params) => {
  log("ui/message", params);
  return {};
};
bridge.onopenlink = async (params) => {
  log("ui/open-link", params);
  return {};
};
bridge.onupdatemodelcontext = async (params) => {
  log("ui/update-model-context", params);
  return {};
};
bridge.onrequestdisplaymode = async (params) => {
  log("ui/request-display-mode", params);
  hostContext = { ...hostContext, displayMode: params.mode };
  bridge.setHostContext(hostContext);
  return { mode: params.mode };
};
bridge.onloggingmessage = (params) => log("notifications/message", params);
bridge.onsizechange = (params) => {
  harness.lastSize = params;
  log("ui/notifications/size-changed", params);
  if (params.height !== undefined) outer.style.height = `${params.height}px`;
};
bridge.oncalltool = async (params) => {
  log("tools/call", params);
  await wait(350);
  if (params.name === "june_remember") {
    return {
      content: [{ type: "text", text: "Saved. June will use this rule from now on." }],
      structuredContent: { ok: true, rules: [], voiceSaved: false },
    };
  }
  if (params.name === "june_profile_save") {
    return {
      content: [{ type: "text", text: "Profile saved. June will use it." }],
      structuredContent: { ok: true, confirmedAt: "2026-12-21T06:30:00.000Z" },
    };
  }
  if (params.name === "june_mark") {
    return { content: [{ type: "text", text: "Marked." }], structuredContent: { ok: true } };
  }
  // June makes the Reel on the creator's Higgsfield account: cost first, then a job that runs.
  if (params.name === "june_make_reel" || params.name === "june_reel_status") {
    const args = (params.arguments ?? {}) as { draftId?: string; confirm?: boolean };
    const estimate = params.name === "june_make_reel" && args.confirm === false;
    return {
      content: [{ type: "text", text: estimate ? "About 12 Higgsfield credits." : "Making it." }],
      structuredContent: {
        draftId: args.draftId,
        state: estimate ? "estimate" : "running",
        credits: estimate ? 12 : null,
        seconds: 9,
        clips: 2,
      },
    };
  }
  // Formats: a pick returns the new state (pickeroffer: the last two picks match, so offer).
  if (params.name === "june_format") {
    const args = (params.arguments ?? {}) as { pick?: string };
    const state = formatState(scenario);
    return {
      content: [{ type: "text", text: "Saved." }],
      structuredContent: { ...state, ask: false, current: args.pick ?? null },
    };
  }
  if (params.name === "june_make" || params.name === "june_make_status") {
    const args = (params.arguments ?? {}) as {
      draftId?: string;
      platform?: string;
      confirm?: boolean;
    };
    const estimate = params.name === "june_make" && args.confirm === false;
    return {
      content: [{ type: "text", text: estimate ? "About 45 Higgsfield credits." : "Making it." }],
      structuredContent: {
        draftId: args.draftId,
        platform: args.platform ?? "x",
        kind: "video",
        state: estimate ? "estimate" : "running",
        credits: estimate ? 45 : null,
        seconds: 8,
        clips: 2,
      },
    };
  }
  return { isError: true, content: [{ type: "text", text: `Unknown tool ${params.name}` }] };
};

async function play() {
  if (scenario === "waiting") return;
  const input = showInput(scenario) as unknown as Record<string, unknown>;
  if (scenario === "loading") {
    // Streaming preview: half of the first draft, still arriving.
    const first = (input.drafts as Record<string, unknown>[])[0] ?? {};
    const xText = String(first.xText ?? "");
    await bridge.sendToolInputPartial({
      arguments: { drafts: [{ ...first, xText: xText.slice(0, 70), igCaption: "", why: "" }] },
    });
    log("→ tool-input-partial", "first draft, partial");
    return;
  }
  await bridge.sendToolInput({ arguments: input });
  log("→ tool-input", `${((input.drafts as unknown[]) ?? []).length} drafts`);
  await wait(250);
  await bridge.sendToolResult(showResult(scenario));
  harness.resultSent = true;
  log("→ tool-result", scenario);
}

async function main() {
  await proxyReady;
  if (!outer.contentWindow) throw new Error("sandbox proxy has no window");
  await bridge.connect(new PostMessageTransport(outer.contentWindow, outer.contentWindow));
  const html = await (await fetch("/card.html")).text();
  await bridge.sendSandboxResourceReady({ html, csp, permissions });
  log("→ sandbox-resource-ready", `${Math.round(html.length / 1024)} KiB`);
}

main().catch((e: unknown) => log("harness error", String(e)));
