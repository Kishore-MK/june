/**
 * MCP App entry: the ext-apps App bridge plus the June card. Handlers are registered before
 * connect() so no tool input/result notification is missed (ext-apps App docs).
 */
import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
  type McpUiHostContext,
} from "@modelcontextprotocol/ext-apps";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { draftsToOpenUI } from "@/card/openui-lang";
import { JuneCard } from "./App";
import { createActionHandler } from "./host-actions";
import { previewOpenUI, readCardMeta, resultText } from "./meta";
import { createStore, type ViewState } from "./store";
import "./styles.css";

const store = createStore();

// Follow the OS until the host sends its theme (styles.css keys dark tokens off data-theme).
applyDocumentTheme(matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

const app = new App(
  { name: "June", version: "0.1.0" },
  // Claude reads this list to offer its expand button and to accept requestDisplayMode.
  { availableDisplayModes: ["inline", "fullscreen"] },
  { autoResize: true },
);

function applyHostContext(ctx: McpUiHostContext | undefined) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
  store.set((s) => ({ host: { ...s.host, ...ctx } }));
}

function showPreview(args: Record<string, unknown> | undefined, streaming: boolean) {
  if (store.get().phase === "ready") return;
  const code = previewOpenUI(args);
  if (code) store.set({ phase: "preview", code, streaming });
  else if (!streaming) store.set({ streaming: false });
}

app.ontoolinputpartial = (params) => showPreview(params.arguments, true);
app.ontoolinput = (params) => showPreview(params.arguments, false);
app.ontoolresult = (result) => {
  if (result.isError) {
    store.set({
      phase: "error",
      streaming: false,
      error: resultText(result) || "June couldn't make this card.",
    });
    return;
  }
  const meta = readCardMeta(result);
  if (meta) {
    const code = meta.openui.trim() || draftsToOpenUI(meta);
    store.set({ phase: "ready", meta, code, streaming: false, error: null });
  } else if (store.get().code) {
    // No card data in _meta: keep the drafts from the tool input (copy/post still work).
    store.set({ phase: "ready", streaming: false });
  } else {
    store.set({ phase: "error", streaming: false, error: "This result has no June card data." });
  }
};
app.ontoolcancelled = () => {
  if (store.get().phase !== "ready") store.set({ phase: "cancelled", streaming: false });
};
app.onhostcontextchanged = (ctx) => applyHostContext(ctx);
app.onteardown = async () => ({});

/** Clipboard API first; execCommand for sandboxes without clipboard-write; false = show a box. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Permission policy blocked it; try the legacy path.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

const handleAction = createActionHandler({
  host: app,
  store,
  copyText,
  openWindow: (url) => {
    window.open(url, "_blank", "noopener,noreferrer");
  },
});

// Keep what the creator tapped across reloads of this view, where the host supports it.
type Saved = Pick<ViewState, "ideas" | "rules"> & { v: 1 };
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let lastSaved = "";
store.subscribe(() => {
  const caps = app.getHostCapabilities()?.viewState;
  if (!caps || caps.readOnly) return;
  const { ideas, rules } = store.get();
  const json = JSON.stringify({ v: 1, ideas, rules } satisfies Saved);
  if (json === lastSaved) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    lastSaved = json;
    app.setViewState(JSON.parse(json)).catch(() => {});
  }, 400);
});

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <JuneCard app={app} store={store} onAction={handleAction} />
    </StrictMode>,
  );
}

app
  .connect()
  .then(() => {
    const ctx = app.getHostContext();
    applyHostContext(ctx);
    const saved = ctx?.viewState as Partial<Saved> | null | undefined;
    if (saved?.v === 1) {
      lastSaved = JSON.stringify(saved);
      store.set({ ideas: saved.ideas ?? {}, rules: saved.rules ?? {} });
    }
    if (store.get().phase === "connecting") store.set({ phase: "waiting" });
  })
  .catch((error: unknown) => {
    console.error("[june] could not connect to the host", error);
    store.set({ phase: "error", error: "June couldn't connect to the chat. Try reloading." });
  });
