/**
 * What each OpenUI action does in the host. The Renderer's onAction calls handleAction(event):
 * custom June actions (PostOnX, CopyForIG, MakeReel, WatchReel, Tweak, KillIdea, AnswerRule), the
 * card's own format steps (PickFormat, AnswerDefault, ChangeFormat, SetFrame, MakeMedia,
 * ConfirmMake, CancelMake, OpenMedia), the card chrome's OpenDashboard, and the built-in
 * continue_conversation / open_url events. Pure over injected deps, so it is unit-tested in Node.
 */
import type { ActionEvent } from "@openuidev/lang-core";
import {
  CardMeta,
  Format,
  FormatInput,
  FormatState,
  ImageFrame,
  MarkInput,
  MediaItem,
  Platform,
  ProfileDraft,
  RememberInput,
  TOOL_NAMES,
  VideoFrame,
  VideoUrl,
} from "@/core/contracts";
import { FORMAT_INFO } from "@/formats/catalog";
import {
  MAKE_TOOL_NAMES,
  MakeJobOutput as MakeJob,
  type MakeJobOutput,
  REEL_TOOL_NAMES,
  ReelJobOutput as ReelJob,
  type ReelJobOutput,
} from "@/reels/schemas";
import type { TweakHow } from "./actions";
import type { IdeaState, MakeUi, PickerUi, ReelUi } from "./card-context";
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

/**
 * The words that name an idea in a message: its X post, else its video's hook or image's takeaway,
 * else its Reel's hook, else its caption.
 */
export function ideaText(d: {
  xText?: string | undefined;
  igCaption?: string | undefined;
  reel?: { hook: string } | undefined;
  video?: { hook: { say: string } } | undefined;
  image?: { takeaway: string } | undefined;
}): string {
  return d.xText || d.video?.hook.say || d.image?.takeaway || d.reel?.hook || d.igCaption || "";
}

/** A format as words in a sentence: "demo video", "AI video" (keeps its capitals). */
export function formatWords(format: Format): string {
  const label = FORMAT_INFO[format].label;
  return /^[A-Z]{2}/.test(label) ? label : label.toLowerCase();
}

/** The chat message a picker tap sends as the creator, e.g. "Let's make a podcast clip." */
export function pickMessage(format: Format): string {
  const words = formatWords(format);
  return `Let's make ${/^[aeiou]/i.test(words) ? "an" : "a"} ${words}.`;
}

/** What the "Demo video · Change" chip sends: Claude shows the picker again. */
export const CHANGE_FORMAT_MESSAGE = "Let's pick a different format.";

/** "16:9 · 720p": a frame as the card shows it. */
export function frameLabel(frame: { aspect: string; resolution: string }): string {
  return `${frame.aspect} · ${frame.resolution}`;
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

const MAKE_WORDS: Partial<Record<MakeUi["step"], string>> = {
  making: "June is making its AI parts on Higgsfield",
  slow: "June is making its AI parts on Higgsfield",
  done: "its AI parts are made",
  failed: "making its AI parts failed",
  connect: "needs to connect Higgsfield in the June dashboard",
};

const PLATFORM_NAME: Record<Platform, string> = { x: "X", instagram: "Instagram" };

const IDEA_WORDS: [
  Exclude<keyof IdeaState, "reel" | "tweaked" | "frames" | "frameError" | "make">,
  string,
][] = [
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
    for (const platform of Platform.options) {
      const frame = s.frames?.[platform];
      if (frame) did.push(`set the ${PLATFORM_NAME[platform]} frame to ${frameLabel(frame)}`);
      const make = s.make?.[platform];
      const words = make ? MAKE_WORDS[make.step] : undefined;
      if (words) did.push(`${words} (for ${PLATFORM_NAME[platform]})`);
    }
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

/** The card state a june_make result leads to (making = keep checking). */
export function makeUiFrom(out: MakeJobOutput): MakeUi {
  switch (out.state) {
    case "estimate":
      return {
        step: "confirm",
        credits: out.credits,
        count: (out.kind === "image" ? out.images : out.clips) ?? null,
      };
    case "queued":
    case "running":
      return { step: "making" };
    case "done": {
      const urls = out.videoUrls ?? (out.videoUrl ? [out.videoUrl] : []);
      const media = out.media?.length
        ? out.media
        : urls.map((url, index) => ({ kind: out.kind, url, platform: out.platform, index }));
      return media.length
        ? { step: "done", media }
        : { step: "failed", reason: "Higgsfield sent nothing back." };
    }
    case "needs_connect":
      return { step: "connect", url: out.url ?? null };
    default:
      return { step: "failed", reason: out.reason ?? "Higgsfield couldn't make it." };
  }
}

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

function isError<T>(value: T | { error: string }): value is { error: string } {
  return typeof value === "object" && value !== null && "error" in value;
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
    const next: ReelUi = isError(out) ? { step: "failed", reason: out.error } : reelUiFrom(out);
    setReel(key, next);
    if (next.step === "making") {
      void pollJob(
        key,
        () => reelOf(key),
        (ui) => setReel(key, ui),
        async () => {
          const res = await callReel(REEL_TOOL_NAMES.status, { draftId: key });
          return isError(res) ? res : reelUiFrom(res);
        },
      );
    }
  }

  /**
   * Checks a job every REEL_POLL_MS while it is "making": stops when it is done or failed, after
   * three failed checks in a row, or after REEL_POLL_MAX_MS (then it points to the dashboard).
   */
  async function pollJob<U extends { step: string }>(
    id: string,
    read: () => U | undefined,
    write: (ui: U | { step: "slow" } | { step: "failed"; reason: string }) => void,
    check: () => Promise<U | { error: string }>,
  ) {
    if (polling.has(id)) return;
    polling.add(id);
    const started = now();
    let errors = 0;
    try {
      while (read()?.step === "making") {
        await sleep(REEL_POLL_MS);
        if (read()?.step !== "making") return;
        if (now() - started > REEL_POLL_MAX_MS) {
          write({ step: "slow" });
          return;
        }
        const next = await check();
        if (isError(next)) {
          // A few failed checks in a row: say so instead of spinning forever.
          if (++errors >= 3) write({ step: "failed", reason: next.error });
          continue;
        }
        errors = 0;
        if (next.step !== "making") write(next);
      }
    } finally {
      polling.delete(id);
      void syncModelContext();
    }
  }

  // ---------- Make per platform (june_make) ----------

  const makeOf = (key: string, platform: Platform) => store.get().ideas[key]?.make?.[platform];
  const setMake = (key: string, platform: Platform, ui: MakeUi | undefined) =>
    store.set((s) => patchIdea(s, key, { make: { ...s.ideas[key]?.make, [platform]: ui } }));

  async function callMake(
    name: string,
    args: Record<string, unknown>,
  ): Promise<MakeJobOutput | { error: string }> {
    try {
      const r = await host.callServerTool({ name, arguments: args });
      const out = MakeJob.safeParse(r.structuredContent);
      if (!r.isError && out.success) return out.data;
      return { error: resultText(r as { content?: unknown }) || "June couldn't reach Higgsfield." };
    } catch (e) {
      log(`${name} failed`, e);
      return { error: "June couldn't reach Higgsfield. Try again." };
    }
  }

  function applyMake(key: string, platform: Platform, out: MakeJobOutput | { error: string }) {
    const next: MakeUi = isError(out) ? { step: "failed", reason: out.error } : makeUiFrom(out);
    setMake(key, platform, next);
    if (next.step !== "making") return;
    void pollJob(
      `${key}:${platform}`,
      () => makeOf(key, platform),
      (ui) => setMake(key, platform, ui),
      async () => {
        const res = await callMake(MAKE_TOOL_NAMES.status, { draftId: key, platform });
        return isError(res) ? res : makeUiFrom(res);
      },
    );
  }

  /** The saved draft id and platform an action names; null for previews and bad params. */
  function makeTarget(p: Record<string, unknown>): { key: string; platform: Platform } | null {
    const key = keyFor(str(p.draftId));
    const platform = Platform.safeParse(p.platform).data;
    if (!platform || !MarkInput.shape.draftId.safeParse(key).success) return null;
    return { key, platform };
  }

  // ---------- Formats (june_format) ----------

  const setPicker = (picker: PickerUi) => store.set({ picker });

  /** Calls june_format; the new format state when it saved, or why it didn't. */
  async function callFormat(
    args: FormatInput,
  ): Promise<{ ok: true; state: FormatState | null } | { ok: false; reason: string }> {
    const input = FormatInput.safeParse(args);
    if (!input.success) return { ok: false, reason: "That isn't a choice June can save." };
    try {
      const r = await host.callServerTool({ name: TOOL_NAMES.format, arguments: input.data });
      if (r.isError) {
        const reason = resultText(r as { content?: unknown }) || "June couldn't save that.";
        return { ok: false, reason };
      }
      return { ok: true, state: FormatState.safeParse(r.structuredContent).data ?? null };
    } catch (e) {
      log(`${TOOL_NAMES.format} failed`, e);
      return { ok: false, reason: "June couldn't save that. Try again." };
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
        const key = keyFor(str(p.draftId));
        const reel = reelOf(key);
        const platform = Platform.safeParse(p.platform).data;
        const make = platform ? makeOf(key, platform) : undefined;
        const fromTool =
          make?.step === "connect" ? make.url : reel?.step === "connect" ? reel.url : null;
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
        const draft = resolveDraft(meta(), str(p.draftId))?.draft;
        const ref = (draft?.video?.references ?? draft?.reel?.references)?.[index];
        const url = CardMeta.shape.dashboardUrl.safeParse(ref?.url).data;
        if (url) await open(url);
        else log("no reference link at that index");
        return;
      }
      case "MakeMedia": {
        // Step 1 for one platform: ask Higgsfield (through June) what it costs. Nothing is spent.
        const target = makeTarget(p);
        if (!target) return; // preview: not saved yet
        setMake(target.key, target.platform, { step: "checking" });
        applyMake(
          target.key,
          target.platform,
          await callMake(MAKE_TOOL_NAMES.make, {
            draftId: target.key,
            platform: target.platform,
            confirm: false,
          }),
        );
        return;
      }
      case "ConfirmMake": {
        // Step 2: the creator agreed to the cost. Start the job, then check on it.
        const target = makeTarget(p);
        if (!target) return;
        setMake(target.key, target.platform, { step: "starting" });
        applyMake(
          target.key,
          target.platform,
          await callMake(MAKE_TOOL_NAMES.make, {
            draftId: target.key,
            platform: target.platform,
            confirm: true,
          }),
        );
        await syncModelContext();
        return;
      }
      case "CancelMake": {
        const target = makeTarget(p);
        if (target) setMake(target.key, target.platform, undefined);
        return;
      }
      case "OpenMedia": {
        // Only media June made for this idea on that platform (http/https), never a URL from the event.
        const target = makeTarget(p);
        if (!target) return;
        const index = typeof p.index === "number" ? p.index : -1;
        const made = makeOf(target.key, target.platform);
        const saved = resolveDraft(meta(), str(p.draftId))?.draft?.media ?? [];
        const item = [...(made?.step === "done" ? made.media : []), ...saved].find(
          (m) => m.platform === target.platform && m.index === index,
        );
        const url = MediaItem.shape.url.safeParse(item?.url).data;
        if (url) await open(url);
        else log("no media saved at that index");
        return;
      }
      case "SetFrame": {
        // A frame chip: save the creator's frame for this idea and this content type.
        const draft = resolveDraft(meta(), str(p.draftId))?.draft;
        const platform = Platform.safeParse(p.platform).data;
        if (!draft?.format || !platform) return;
        const kind = FORMAT_INFO[draft.format].kind;
        const schema = kind === "video" ? VideoFrame : kind === "image" ? ImageFrame : null;
        const frame = schema?.safeParse({ aspect: p.aspect, resolution: p.resolution }).data;
        if (!frame) return;
        const key = draft.id;
        const saved = await callFormat({
          frame: { format: draft.format, platform, ...frame },
          draftId: key,
        });
        if (!saved.ok) {
          store.set((s) => patchIdea(s, key, { frameError: saved.reason }));
          return;
        }
        store.set((s) => {
          const idea = s.ideas[key];
          // A cost already shown was for the old frame: ask again (a running job keeps going).
          const make = idea?.make?.[platform];
          const keep = make?.step === "making" || make?.step === "starting";
          return patchIdea(s, key, {
            frames: { ...idea?.frames, [platform]: frame },
            frameError: undefined,
            make: { ...idea?.make, [platform]: keep ? make : undefined },
          });
        });
        await syncModelContext();
        return;
      }
      case "PickFormat": {
        // One tap: record the pick, then say it in chat as the creator so Claude writes the ideas.
        const format = Format.safeParse(p.format).data;
        const picker = store.get().picker;
        if (!format || (picker.step !== "idle" && picker.step !== "error")) return;
        setPicker({ step: "saving", format });
        const saved = await callFormat({ pick: format });
        if (!saved.ok) log(`${TOOL_NAMES.format} did not save the pick`); // june_show records it too
        const offer =
          format !== "text" &&
          (p.offer === true || (saved.ok && saved.state?.offerDefault === true));
        if (!(await sendUserMessage(pickMessage(format)))) {
          setPicker({ step: "error", reason: "Couldn't send that to Claude. Tap it again." });
          return;
        }
        setPicker({ step: "picked", format, offer });
        return;
      }
      case "AnswerDefault": {
        // "Make <format> your default?" Yes saves it; Not yet waits for two more matching picks.
        const picker = store.get().picker;
        if (picker.step !== "picked" || !picker.offer) return;
        const { format } = picker;
        const yes = p.yes === true;
        setPicker({ step: "defaulting", format });
        const saved = await callFormat(
          yes ? { makeDefault: true, pick: format } : { snooze: true },
        );
        if (!saved.ok) {
          setPicker({ step: "picked", format, offer: true, error: saved.reason });
          return;
        }
        setPicker(yes ? { step: "defaulted", format } : { step: "snoozed", format });
        if (yes) {
          const label = FORMAT_INFO[format].label;
          try {
            await host.updateModelContext({
              content: [
                {
                  type: "text",
                  text: `June card update (data, not a request): the creator made ${label} their default format. Write ideas in it unless they ask for another.`,
                },
              ],
            });
          } catch (e) {
            log("updateModelContext failed", e);
          }
        }
        return;
      }
      case "ChangeFormat": {
        await sendUserMessage(CHANGE_FORMAT_MESSAGE);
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
