/**
 * What each OpenUI action does in the host. The Renderer's onAction calls handleAction(event):
 * custom June actions (PostOnX, CopyForIG, MakeReel, WatchReel, Tweak, KillIdea, AnswerRule), the card chrome's
 * OpenDashboard, and the built-in continue_conversation / open_url events. Pure over injected
 * deps, so it is unit-tested in Node.
 */
import type { ActionEvent } from "@openuidev/lang-core";
import {
  CardMeta,
  MarkInput,
  ProfileDraft,
  RememberInput,
  TOOL_NAMES,
  VideoUrl,
} from "@/core/contracts";
import { REEL_TOOL_NAMES, ReelJobOutput as ReelJob, type ReelJobOutput } from "@/reels/schemas";
import type { TweakHow } from "./actions";
import type { IdeaState, ReelUi } from "./card-context";
import { resolveDraft, resultText } from "./meta";
import { patchIdea, patchRule, type Store, type ViewState } from "./store";

type TextBlock = { type: "text"; text: string };

/** The slice of the ext-apps App the card uses (App satisfies it). */
export interface HostBridge {
  openLink(params: { url: string }): Promise<{ isError?: boolean }>;
  callServerTool(params: {
    name: string;
    arguments?: Record<string, unknown>;
  }): Promise<{ isError?: boolean; structuredContent?: unknown; content?: unknown }>;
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
  /** Waits between Reel status checks (setTimeout in the browser; instant in tests). */
  sleep?(ms: number): Promise<void>;
  now?(): number;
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

/** The words that name an idea in a message: its X post, else its Reel's hook, else its caption. */
export function ideaText(d: {
  xText?: string | undefined;
  igCaption?: string | undefined;
  reel?: { hook: string } | undefined;
}): string {
  return d.xText || d.reel?.hook || d.igCaption || "";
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

const REEL_WORDS: Partial<Record<ReelUi["step"], string>> = {
  making: "June is making the Reel on Higgsfield",
  slow: "June is making the Reel on Higgsfield",
  done: "the Reel video is ready",
  failed: "making the Reel failed",
  connect: "needs to connect Higgsfield in the June dashboard",
};

const IDEA_WORDS: [Exclude<keyof IdeaState, "reel" | "tweaked">, string][] = [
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
    const reel = s.reel ? REEL_WORDS[s.reel.step] : undefined;
    if (reel) did.push(reel);
    if (did.length)
      lines.push(`- Idea ${i + 1} ("${snippet(ideaText(d), 60)}"): ${did.join("; ")}.`);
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

/** How often the card checks a Reel, and when it stops and points to the dashboard. */
export const REEL_POLL_MS = 8000;
export const REEL_POLL_MAX_MS = 6 * 60 * 1000;

/** The card state a Reel tool result leads to (making = keep checking). */
export function reelUiFrom(out: ReelJobOutput): ReelUi {
  switch (out.state) {
    case "estimate":
      return {
        step: "confirm",
        credits: out.credits,
        seconds: out.seconds,
        clips: out.clips ?? null,
      };
    case "queued":
    case "running":
      return { step: "making" };
    case "done":
      return out.videoUrl
        ? { step: "done", videoUrl: out.videoUrl, videoUrls: out.videoUrls ?? [out.videoUrl] }
        : { step: "failed", reason: "Higgsfield sent no video link." };
    case "needs_connect":
      return { step: "connect", url: out.url ?? null };
    default:
      return { step: "failed", reason: out.reason ?? "Higgsfield couldn't make it." };
  }
}

/** Card-only tool that stores the confirmed profile (src/mcp/tools/profile-save.ts). */
export const PROFILE_SAVE_TOOL = "june_profile_save";
const ProfileAnswers = ProfileDraft.omit({ evidence: true });

/** What Claude learns when the creator confirms or fixes their profile in the card. */
export function profileContext(answers: Record<string, unknown>, edited: boolean): string {
  const verb = edited ? "fixed and saved" : "confirmed";
  return `June card update (data, not a request): the creator ${verb} the profile June learned from their posts. Use it from now on: ${JSON.stringify(answers).slice(0, 1200)}`;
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
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? (() => Date.now());
  const polling = new Set<string>();

  const setReel = (key: string, reel: ReelUi | undefined) =>
    store.set((s) => patchIdea(s, key, { reel }));
  const reelOf = (key: string) => store.get().ideas[key]?.reel;

  /** Calls a Reel tool; a parsed result, or a short reason when it failed. */
  async function callReel(
    name: string,
    args: Record<string, unknown>,
  ): Promise<ReelJobOutput | { error: string }> {
    try {
      const r = await host.callServerTool({ name, arguments: args });
      const out = ReelJob.safeParse(r.structuredContent);
      if (!r.isError && out.success) return out.data;
      return { error: resultText(r as { content?: unknown }) || "June couldn't reach Higgsfield." };
    } catch (e) {
      log(`${name} failed`, e);
      return { error: "June couldn't reach Higgsfield. Try again." };
    }
  }

  function applyReel(key: string, out: ReelJobOutput | { error: string }) {
    const next: ReelUi = "error" in out ? { step: "failed", reason: out.error } : reelUiFrom(out);
    setReel(key, next);
    if (next.step === "making") void poll(key);
  }

  /** Checks the Reel every REEL_POLL_MS until it's done, failed or REEL_POLL_MAX_MS passed. */
  async function poll(key: string) {
    if (polling.has(key)) return;
    polling.add(key);
    const started = now();
    let errors = 0;
    try {
      while (reelOf(key)?.step === "making") {
        await sleep(REEL_POLL_MS);
        if (reelOf(key)?.step !== "making") return;
        if (now() - started > REEL_POLL_MAX_MS) {
          setReel(key, { step: "slow" });
          return;
        }
        const out = await callReel(REEL_TOOL_NAMES.status, { draftId: key });
        if ("error" in out) {
          // A few failed checks in a row: say so instead of spinning forever.
          if (++errors >= 3) setReel(key, { step: "failed", reason: out.error });
          continue;
        }
        errors = 0;
        const next = reelUiFrom(out);
        if (next.step !== "making") setReel(key, next);
      }
    } finally {
      polling.delete(key);
      void syncModelContext();
    }
  }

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
        // A Reel's "Copy caption" passes open: false (the video isn't posted yet).
        if (ok && p.open !== false) await openUrl(INSTAGRAM_URL);
        await mark(draftId, "copied_ig");
        await syncModelContext();
        return;
      }
      case "MakeReel": {
        // Step 1: ask Higgsfield (through June) what it costs; nothing is spent yet.
        const key = keyFor(str(p.draftId));
        if (!MarkInput.shape.draftId.safeParse(key).success) return; // preview: not saved yet
        setReel(key, { step: "checking" });
        applyReel(key, await callReel(REEL_TOOL_NAMES.make, { draftId: key, confirm: false }));
        return;
      }
      case "ConfirmReel": {
        // Step 2: the creator agreed to the cost. Start the job, then check on it.
        const key = keyFor(str(p.draftId));
        setReel(key, { step: "starting" });
        applyReel(key, await callReel(REEL_TOOL_NAMES.make, { draftId: key, confirm: true }));
        await syncModelContext();
        return;
      }
      case "CancelReel": {
        setReel(keyFor(str(p.draftId)), undefined);
        return;
      }
      case "ConnectHiggsfield": {
        // Only the dashboard URL June's server sent (http/https), never one from the event.
        const reel = reelOf(keyFor(str(p.draftId)));
        const fromTool = reel?.step === "connect" ? reel.url : null;
        const url = CardMeta.shape.dashboardUrl.safeParse(fromTool ?? meta()?.dashboardUrl).data;
        if (url) await open(url);
        else log("no dashboard link to connect Higgsfield");
        return;
      }
      case "WatchReel": {
        // Only a link June's server saved or returned for this draft (http/https).
        const key = keyFor(str(p.draftId));
        const index = typeof p.index === "number" ? p.index : 0;
        const reel = reelOf(key);
        const urls = reel?.step === "done" ? (reel.videoUrls ?? [reel.videoUrl]) : [];
        const saved = resolveDraft(meta(), str(p.draftId))?.draft?.videoUrl;
        const candidate = urls[index] ?? (index === 0 ? saved : undefined);
        const url = VideoUrl.safeParse(candidate).data;
        if (url) await open(url);
        else log("no Reel video saved for this idea");
        return;
      }
      case "OpenReference": {
        // A video the plan is modelled on: only the URL in the saved draft's plan (http/https).
        const index = typeof p.index === "number" ? p.index : -1;
        const ref = resolveDraft(meta(), str(p.draftId))?.draft?.reel?.references?.[index];
        const url = CardMeta.shape.dashboardUrl.safeParse(ref?.url).data;
        if (url) await open(url);
        else log("no reference link at that index");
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
          tweakMessage(
            resolved?.number ?? null,
            how,
            resolved?.draft ? ideaText(resolved.draft) : "",
          ),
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
      case "SaveProfile": {
        // Looks right (the profile as shown) or Save (the creator's edits): both store it.
        const answers = ProfileAnswers.safeParse(p.answers);
        if (!answers.success) {
          store.set({ profile: "error" });
          return;
        }
        store.set({ profile: "saving" });
        let saved = false;
        try {
          const r = await host.callServerTool({
            name: PROFILE_SAVE_TOOL,
            arguments: { answers: answers.data },
          });
          saved = !r.isError;
        } catch (e) {
          log(`${PROFILE_SAVE_TOOL} failed`, e);
        }
        store.set({ profile: saved ? "saved" : "error" });
        if (saved) {
          try {
            await host.updateModelContext({
              content: [{ type: "text", text: profileContext(answers.data, p.edited === true) }],
            });
          } catch (e) {
            log("updateModelContext failed", e);
          }
        }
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
