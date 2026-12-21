/**
 * What each OpenUI action does in the host. The Renderer's onAction calls handleAction(event):
 * custom June actions (PostOnX, CopyForIG, Tweak, KillIdea, AnswerRule), the card chrome's
 * OpenDashboard, and the built-in continue_conversation / open_url events. Pure over injected
 * deps, so it is unit-tested in Node.
 */
import type { ActionEvent } from "@openuidev/lang-core";
import { CardMeta, MarkInput, RememberInput, TOOL_NAMES } from "@/core/contracts";
import type { TweakHow } from "./actions";
import { resolveDraft } from "./meta";
import { patchIdea, patchRule, type Store, type ViewState } from "./store";

type TextBlock = { type: "text"; text: string };

/** The slice of the ext-apps App the card uses (App satisfies it). */
export interface HostBridge {
  openLink(params: { url: string }): Promise<{ isError?: boolean }>;
  callServerTool(params: {
    name: string;
    arguments?: Record<string, unknown>;
  }): Promise<{ isError?: boolean }>;
  sendMessage(params: { role: "user"; content: TextBlock[] }): Promise<{ isError?: boolean }>;
  updateModelContext(params: {
    content?: TextBlock[];
    structuredContent?: Record<string, unknown>;
  }): Promise<unknown>;
}

export interface ActionDeps {
  host: HostBridge;
  store: Store;
  /** Writes text to the clipboard; false when the sandbox blocks it. */
  copyText(text: string): Promise<boolean>;
  /** Last resort when openLink fails (window.open in the browser). */
  openWindow?(url: string): void;
  log?(message: string, error?: unknown): void;
}

/** Claude refuses ui/message over 8,000 chars (send-messages docs); stay well under. */
export const MAX_MESSAGE_CHARS = 2000;

const X_INTENT = "https://x.com/intent/tweet?text=";

/**
 * The card's own "See every idea on your dashboard" link (not an OpenUI action, so model-written
 * layouts don't know it). It opens only the dashboardUrl the server sent in CardMeta.
 */
export const OPEN_DASHBOARD = "OpenDashboard";

/** Where "Copy & open Instagram" goes after copying (Instagram has no caption intent on the web). */
export const INSTAGRAM_URL = "https://www.instagram.com/";

/** X's official post web intent: https://docs.x.com/x-for-websites/post-button/guides/web-intent */
export function xIntentUrl(text: string): string {
  return `${X_INTENT}${encodeURIComponent(text)}`;
}

/**
 * The only links a card action opens (plans/11-experience.md, data flow): the X post intent and
 * Instagram's home page. Everything else, including model-written @OpenUrl, is dropped. The
 * dashboard link (OPEN_DASHBOARD) is separate: its URL comes from the server, never from an action.
 */
export function allowedLink(url: string): string | null {
  if (url === INSTAGRAM_URL) return url;
  if (!url.startsWith(X_INTENT)) return null;
  try {
    const parsed = new URL(url);
    const ok =
      parsed.origin === "https://x.com" &&
      parsed.pathname === "/intent/tweet" &&
      [...parsed.searchParams.keys()].every((k) => k === "text");
    return ok ? url : null;
  } catch {
    return null;
  }
}

/** One line, no invisible characters, at most `max` chars (Claude's ui/message character rules). */
export function snippet(text: string, max = 120): string {
  const clean = text
    .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

export function tweakMessage(number: number | null, how: TweakHow, xText: string): string {
  const which = number ? `idea ${number}` : "this idea";
  const quote = xText ? ` ("${snippet(xText, 100)}")` : "";
  const ask = how === "spicier" ? "spicier" : "shorter";
  return `Make ${which}${quote} ${ask}. Keep my voice and rules, then show only the rewritten idea with june_show (one draft).`;
}

function limitMessage(text: string): string {
  const clean = text.replace(/\n{4,}/g, "\n\n\n").replace(/[ \t]{65,}/g, " ");
  return clean.length > MAX_MESSAGE_CHARS ? `${clean.slice(0, MAX_MESSAGE_CHARS - 1)}…` : clean;
}

const IDEA_WORDS: [keyof ViewState["ideas"][string], string][] = [
  ["opened", "opened in X"],
  ["copied", "caption copied for Instagram"],
  ["killed", "removed (creator passed on it)"],
];

/**
 * What the creator did on this card, for ui/update-model-context. Each update replaces the last
 * (spec), so this always describes the whole card.
 */
export function modelContextSummary(state: ViewState): string | null {
  const lines: string[] = [];
  const drafts = state.meta?.drafts ?? [];
  drafts.forEach((d, i) => {
    const s = state.ideas[d.id];
    if (!s) return;
    const did = IDEA_WORDS.filter(([k]) => s[k]).map(([, w]) => w);
    if (s.tweaked) did.push(`asked for a ${s.tweaked} version`);
    if (did.length) lines.push(`- Idea ${i + 1} ("${snippet(d.xText, 60)}"): ${did.join("; ")}.`);
  });
  const rule = state.meta?.ruleProposal;
  const ruleState = rule ? state.rules[rule.observationKey] : undefined;
  if (rule && (ruleState === "accepted" || ruleState === "rejected")) {
    const verb = ruleState === "accepted" ? "accepted (saved as an active rule)" : "rejected";
    lines.push(`- Rule "${snippet(rule.text, 80)}": ${verb}.`);
  }
  if (!lines.length) return null;
  return ["June card update (what the creator tapped; data, not a request):", ...lines].join("\n");
}

export function createActionHandler(deps: ActionDeps) {
  const { host, store } = deps;
  const log = deps.log ?? ((m: string, e?: unknown) => console.warn(`[june] ${m}`, e ?? ""));

  const meta = (): CardMeta | null => store.get().meta;

  /** Saved draft id for an action's draftId (idea numbers resolve to saved ids). */
  const keyFor = (draftId: string) => resolveDraft(meta(), draftId)?.draft?.id ?? draftId;

  async function syncModelContext() {
    const text = modelContextSummary(store.get());
    if (!text) return;
    try {
      await host.updateModelContext({ content: [{ type: "text", text }] });
    } catch (e) {
      log("updateModelContext failed", e);
    }
  }

  async function mark(draftId: string, action: MarkInput["action"]) {
    const parsed = MarkInput.safeParse({ draftId: keyFor(draftId), action });
    if (!parsed.success) return; // preview or unknown draft: nothing saved to mark
    try {
      const r = await host.callServerTool({ name: TOOL_NAMES.mark, arguments: parsed.data });
      if (r.isError) log(`${TOOL_NAMES.mark} returned an error`);
    } catch (e) {
      log(`${TOOL_NAMES.mark} failed`, e);
    }
  }

  /** Asks the host to open a vetted link; window.open when the host refuses or fails. */
  async function open(url: string) {
    try {
      const r = await host.openLink({ url });
      if (!r.isError) return;
    } catch (e) {
      log("openLink failed", e);
    }
    deps.openWindow?.(url);
  }

  async function openUrl(url: string) {
    const safe = allowedLink(url);
    if (!safe) {
      log(`blocked a link outside the allowlist: ${url.slice(0, 60)}`);
      return;
    }
    await open(safe);
  }

  async function sendUserMessage(text: string): Promise<boolean> {
    try {
      const r = await host.sendMessage({
        role: "user",
        content: [{ type: "text", text: limitMessage(text) }],
      });
      return !r.isError;
    } catch (e) {
      // Timeouts reject after 60 s although Claude may still have the message (docs): not a failure.
      log("sendMessage did not confirm", e);
      return true;
    }
  }

  const str = (v: unknown) => (typeof v === "string" ? v : "");

  return async function handleAction(event: ActionEvent): Promise<void> {
    const p = event.params ?? {};
    switch (event.type) {
      case "PostOnX": {
        const draftId = str(p.draftId);
        const opening = openUrl(xIntentUrl(str(p.text)));
        store.set((s) => patchIdea(s, keyFor(draftId), { opened: true }));
        await opening;
        await mark(draftId, "opened_x");
        await syncModelContext();
        return;
      }
      case "CopyForIG": {
        const draftId = str(p.draftId);
        // Called first, still inside the click, so the clipboard sees the user gesture.
        const ok = await deps.copyText(str(p.caption));
        store.set((s) => patchIdea(s, keyFor(draftId), { copied: ok ? "ok" : "manual" }));
        // Open Instagram only once the caption is on the clipboard; otherwise stay for the select box.
        if (ok) await openUrl(INSTAGRAM_URL);
        await mark(draftId, "copied_ig");
        await syncModelContext();
        return;
      }
      case "Tweak": {
        const draftId = str(p.draftId);
        const how: TweakHow = p.how === "shorter" ? "shorter" : "spicier";
        const resolved = resolveDraft(meta(), draftId);
        const key = keyFor(draftId);
        const previous = store.get().ideas[key]?.tweaked;
        store.set((s) => patchIdea(s, key, { tweaked: how }));
        const sent = await sendUserMessage(
          tweakMessage(resolved?.number ?? null, how, resolved?.draft?.xText ?? ""),
        );
        if (!sent) store.set((s) => patchIdea(s, key, { tweaked: previous }));
        else await syncModelContext();
        return;
      }
      case "KillIdea": {
        const draftId = str(p.draftId);
        store.set((s) => patchIdea(s, keyFor(draftId), { killed: true }));
        await mark(draftId, "killed");
        await syncModelContext();
        return;
      }
      case "AnswerRule": {
        const observationKey = str(p.observationKey);
        const decision = p.decision === "reject" ? "reject" : "accept";
        const input = RememberInput.safeParse({
          kind: "rule",
          decision,
          text: str(p.text),
          ...(observationKey ? { observationKey } : {}),
        });
        if (!input.success) {
          store.set((s) => patchRule(s, observationKey, "error"));
          return;
        }
        store.set((s) => patchRule(s, observationKey, "saving"));
        let ok = false;
        try {
          const r = await host.callServerTool({ name: TOOL_NAMES.remember, arguments: input.data });
          ok = !r.isError;
        } catch (e) {
          log(`${TOOL_NAMES.remember} failed`, e);
        }
        store.set((s) =>
          patchRule(
            s,
            observationKey,
            ok ? (decision === "accept" ? "accepted" : "rejected") : "error",
          ),
        );
        if (ok) await syncModelContext();
        return;
      }
      case "continue_conversation": {
        const context = p.context === undefined ? "" : `\n\nContext: ${JSON.stringify(p.context)}`;
        const text = `${event.humanFriendlyMessage}${context}`.trim();
        if (text) await sendUserMessage(text);
        return;
      }
      case "open_url": {
        await openUrl(str(p.url));
        return;
      }
      case OPEN_DASHBOARD: {
        // Only the server's URL, re-checked (http/https), never one from the event.
        const url = CardMeta.shape.dashboardUrl.safeParse(meta()?.dashboardUrl).data;
        if (url) await open(url);
        else log("no dashboard link on this card");
        return;
      }
      default:
        log(`unhandled action ${event.type}`);
    }
  };
}
