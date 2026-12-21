/**
 * June's OpenUI component library. The model (through june_ui_guide) and draftsToOpenUI write
 * OpenUI Lang against it; <Renderer library={juneLibrary}> draws it inside the MCP App.
 * Flow: plans/11-experience.md. Look: plans/12-monochrome-design.md (grey scale, no emoji).
 *
 * Props key order is the positional argument order in OpenUI Lang, so never reorder keys:
 * src/card/generated/openui.ts (prompt + JSON schema) is generated from this file, and a test
 * fails when it is stale. Regenerate with: scripts/dc npx tsx ui/scripts/gen-openui.ts
 *
 * No CSS imports here: the generator and the server-side tests load this file in plain Node.
 * Post text is always rendered as React text, never as HTML.
 */
import {
  type ActionPlan,
  action,
  createLibrary,
  defineComponent,
  useIsStreaming,
  useTriggerAction,
} from "@openuidev/react-lang";
import {
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { z } from "zod";
import { ProfileDraft, ReelPlan } from "@/core/contracts";
import { reelHasAiVideo } from "@/reels/schemas";
import {
  cadenceLine,
  GOAL_LABEL,
  GOALS,
  IG_CADENCE,
  MAIN_PLATFORMS,
  PLATFORM_LABEL,
  TONE_LABEL,
  TONES,
  X_CADENCE,
} from "@/site/onboarding/schema";
import { juneActions, type RuleDecision, type TweakHow } from "./actions";
import { type ProfileState, type ReelUi, useCardView } from "./card-context";
import { ChevronRight, InstagramLogo, Person, TrendUp, XLogo } from "./icons";

/** One custom-action step, in the plan shape the renderer runs (`{ steps: [...] }`). */
export function actionPlan(name: string, params: Record<string, unknown>): ActionPlan {
  return { steps: [{ type: "custom_action", name, params }] };
}

function useFire() {
  const trigger = useTriggerAction();
  return (name: string, params: Record<string, unknown>) =>
    void trigger("", undefined, actionPlan(name, params));
}

function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}

export function scoreTone(score: number): "hot" | "warm" | "cool" {
  if (score >= 8) return "hot";
  if (score >= 6) return "warm";
  return "cool";
}

/** The words that replace the numeric score (plans/11-experience.md). */
export function vibe(score: number): string {
  const tone = scoreTone(score);
  if (tone === "hot") return "Hot pick";
  if (tone === "warm") return "Solid";
  return "Worth a try";
}

const PICTOGRAPH =
  /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*|[\uFE0F\u200D]/gu;

/**
 * Card chrome the model or server writes (greeting, labels, button text) without emoji: the card is
 * monochrome (plans/12-monochrome-design.md). Never used on post text, which the creator copies.
 */
export function plain(text: string): string {
  return text
    .replace(PICTOGRAPH, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function isEvergreen(topic: string): boolean {
  return topic.trim().toLowerCase() === "evergreen";
}

/** How long Skip's fly-out runs (styles.css .jn-idea.is-gone) before the idea leaves the deck. */
const FLY_MS = 300;
/** How long a Spicier/Shorter idea shimmers; Claude shows the rewrite as a new card below. */
const REWRITE_MS = 20000;

/** The draftId of a rendered PostCard element, or null for anything else. */
function draftIdOf(node: unknown): string | null {
  if (!node || typeof node !== "object") return null;
  const n = node as { type?: unknown; typeName?: unknown; props?: { draftId?: unknown } };
  if (n.type !== "element" || n.typeName !== "PostCard") return null;
  return typeof n.props?.draftId === "string" ? n.props.draftId : null;
}

function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// ---------- Layout ----------

/** Groups runs of PostCards so a column Stack can show each run as one swipeable deck. */
export function groupPostCards(children: unknown[]): (unknown | { deck: unknown[] })[] {
  const out: (unknown | { deck: unknown[] })[] = [];
  for (const child of children) {
    const last = out[out.length - 1] as { deck?: unknown[] } | undefined;
    if (draftIdOf(child) === null) out.push(child);
    else if (last && Array.isArray(last.deck)) last.deck.push(child);
    else out.push({ deck: [child] });
  }
  return out;
}

const Stack = defineComponent({
  name: "Stack",
  description:
    'Layout container and the root of every card. direction "column" (default) or "row"; gap "s", "m" (default) or "l". PostCards next to each other in a column show as a swipeable deck, one at a time.',
  props: z.object({
    children: z.array(z.any()),
    direction: z.enum(["column", "row"]).optional(),
    gap: z.enum(["s", "m", "l"]).optional(),
  }),
  component: ({ props, renderNode }) => {
    const row = props.direction === "row";
    const children = Array.isArray(props.children) ? props.children : [];
    return (
      <div className={cx("jn-stack", row && "jn-stack--row", `jn-gap-${props.gap ?? "m"}`)}>
        {row
          ? renderNode(children)
          : groupPostCards(children).map((item, i) => {
              const deck = (item as { deck?: unknown[] }).deck;
              return Array.isArray(deck) ? (
                <DeckView
                  key={`deck-${draftIdOf(deck[0]) ?? i}`}
                  items={deck}
                  renderNode={renderNode}
                />
              ) : (
                <Fragment key={(item as { statementId?: string }).statementId ?? i}>
                  {renderNode(item)}
                </Fragment>
              );
            })}
      </div>
    );
  },
});

const CardHeader = defineComponent({
  name: "CardHeader",
  description:
    'The greeting at the top, e.g. "Hey @maya", with a short subline such as "3 posts ready for today". Put it first.',
  props: z.object({
    title: z.string(),
    subtitle: z.string().optional(),
  }),
  component: ({ props }) => {
    const { cleared } = useCardView();
    const sub = plain(cleared ? "All caught up for today" : (props.subtitle ?? ""));
    return (
      <header className="jn-hello">
        <h2 className="jn-hello__title">{plain(props.title)}</h2>
        {sub ? <p className="jn-hello__sub">{sub}</p> : null}
      </header>
    );
  },
});

const Text = defineComponent({
  name: "Text",
  description:
    'A short line of text. tone "body" (default), "muted", or "label" (small heading, e.g. a day).',
  props: z.object({
    text: z.string(),
    tone: z.enum(["body", "muted", "label"]).optional(),
  }),
  component: ({ props }) => (
    <p className={cx("jn-text", `jn-text--${props.tone ?? "body"}`)}>{plain(props.text)}</p>
  ),
});

// ---------- Small pieces ----------

function trendLabel(topic: string): string {
  return isEvergreen(topic) ? "Evergreen" : topic;
}

function TrendChipView({ topic, heat }: { topic: string; heat?: number | null }) {
  return (
    <span className="jn-trend" title={heat != null ? `${topic} · heat ${Math.round(heat)}` : topic}>
      <TrendUp width={15} height={15} />
      <span className="jn-trend__label">{trendLabel(topic)}</span>
    </span>
  );
}

const TrendChip = defineComponent({
  name: "TrendChip",
  description: 'The trend an idea rides, e.g. "#homecafe". "evergreen" shows Evergreen.',
  props: z.object({
    topic: z.string(),
    heat: z.number().optional(),
  }),
  component: ({ props }) => <TrendChipView topic={props.topic} heat={props.heat} />,
});

function VibeView({ score }: { score: number }) {
  const value = Math.max(0, Math.min(10, Math.round(score)));
  return (
    <span className="jn-vibe" role="img" aria-label={`${vibe(value)}: score ${value} out of 10`}>
      {vibe(value)}
      <span className="jn-vibe__bar" aria-hidden>
        <span style={{ width: `${value * 10}%` }} />
      </span>
    </span>
  );
}

const ScoreBadge = defineComponent({
  name: "ScoreBadge",
  description: "June's 1-10 confidence, shown as Hot pick, Solid or Worth a try with a thin bar.",
  props: z.object({ score: z.number() }),
  component: ({ props }) => <VibeView score={props.score} />,
});

// ---------- Buttons ----------

function Pill({
  children,
  onClick,
  variant,
  disabled,
  done,
  label,
}: {
  children: ReactNode;
  onClick: () => void;
  variant: "primary" | "ig" | "soft" | "ghost";
  disabled?: boolean;
  done?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      className={cx("jn-btn", `jn-btn--${variant}`, done && "is-done")}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
    >
      {children}
    </button>
  );
}

const Button = defineComponent({
  name: "Button",
  description:
    'A button for custom layouts. action is one step or Action([...]); variant "primary" (default) or "secondary".',
  props: z.object({
    label: z.string(),
    action: action().optional(),
    variant: z.enum(["primary", "secondary"]).optional(),
  }),
  component: ({ props }) => {
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    const { preview } = useCardView();
    return (
      <Pill
        variant={props.variant === "secondary" ? "soft" : "primary"}
        disabled={streaming || preview}
        onClick={() => void trigger(props.label, undefined, props.action as ActionPlan | undefined)}
      >
        {plain(props.label)}
      </Pill>
    );
  },
});

// ---------- PostCard ----------

const CAPTION_CLAMP_CHARS = 240;
/** X's limit; the preview always shows the count against it. */
const X_LIMIT = 280;
/** A shot prompt longer than this is clamped to two lines until "Show full prompts". */
const PROMPT_CLAMP_CHARS = 110;

function CopyBox({ text }: { text: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <div className="jn-copybox">
      <p className="jn-copybox__hint">Press and hold to copy (or ⌘C / Ctrl+C).</p>
      <textarea
        ref={ref}
        className="jn-copybox__area"
        readOnly
        value={text}
        rows={Math.min(6, Math.max(3, text.split("\n").length))}
        onFocus={(e) => e.currentTarget.select()}
      />
    </div>
  );
}

function initialOf(handle: string | null): ReactNode {
  const letter = handle?.match(/[a-z0-9]/i)?.[0];
  return letter ? letter.toUpperCase() : <Person width={16} height={16} />;
}

const REWRITE_LABEL: Record<TweakHow, string> = {
  spicier: "Making it spicier…",
  shorter: "Making it shorter…",
};

function isLongText(text: string): boolean {
  return text.length > CAPTION_CLAMP_CHARS || text.split("\n").length > 6;
}

function Who({ handle }: { handle: string | null }) {
  return (
    <div className="jn-idea__who">
      <span className="jn-avatar" aria-hidden>
        {initialOf(handle)}
      </span>
      <span className="jn-idea__handle">{handle ? `@${handle}` : "You"}</span>
      <span className="jn-idea__when">· now</span>
    </div>
  );
}

/** The X tab: the post exactly as it will go out, full text and line breaks, never clamped. */
export function XPostPreview({ text, handle }: { text: string; handle: string | null }) {
  const length = [...text].length;
  return (
    <div className="jn-post">
      <Who handle={handle} />
      <p className="jn-post__text">{text}</p>
      <div className="jn-post__foot">
        <span>This is exactly what will be posted</span>
        <span className={cx("jn-count", length > X_LIMIT && "is-over")}>
          {length}/{X_LIMIT}
        </span>
      </div>
    </div>
  );
}

/** An Instagram caption (older drafts, or no Reel plan), clamped with Show all. */
function CaptionPreview({ text, handle }: { text: string; handle: string | null }) {
  const [expanded, setExpanded] = useState(false);
  const long = isLongText(text);
  return (
    <div className="jn-post">
      <Who handle={handle} />
      <p className={cx("jn-post__text", long && !expanded && "is-clamped")}>{text}</p>
      {long ? (
        <button type="button" className="jn-more" onClick={() => setExpanded((v) => !v)}>
          {expanded ? "Show less" : "Show all"}
        </button>
      ) : null}
    </div>
  );
}

function sumSeconds(list: { seconds: number }[] | undefined): number {
  return (list ?? []).reduce((sum, s) => sum + s.seconds, 0);
}

/** "0:07" for 7 seconds: where an A-roll line starts. */
function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** One numbered row: "1 · 4s", an optional tag, the main text and a muted prompt. */
function ShotRow({
  label,
  tag,
  text,
  sub,
  clamp,
}: {
  label: string;
  tag?: string;
  text?: string;
  sub?: string;
  clamp: boolean;
}) {
  return (
    <li className="jn-shot">
      <span className="jn-shot__num">{label}</span>
      <div className="jn-shot__body">
        {text || tag ? (
          <p className="jn-shot__text">
            {tag ? <span className="jn-tag">{tag}</span> : null}
            {text}
          </p>
        ) : null}
        {sub ? (
          <p
            className={cx(
              "jn-shot__prompt",
              clamp && sub.length > PROMPT_CLAMP_CHARS && "is-clamped",
            )}
          >
            {sub}
          </p>
        ) : null}
      </div>
    </li>
  );
}

/**
 * The Instagram tab when the idea is a Reel: hook, then "A-roll · say this" (timed lines), B-roll
 * (Film / AI), or the older AI shots, then audio, caption and the videos it is modelled on.
 */
export function ReelPlanView({
  reel,
  onReference,
}: {
  reel: ReelPlan;
  onReference?: (i: number) => void;
}) {
  const [full, setFull] = useState(false);
  const [fullCaption, setFullCaption] = useState(false);
  const shots = reel.broll?.length ? [] : (reel.shots ?? []);
  const total = Math.max(sumSeconds(reel.aroll), sumSeconds(reel.broll), sumSeconds(shots));
  const prompts = [...(reel.broll ?? []).map((b) => b.prompt ?? ""), ...shots.map((s) => s.prompt)];
  const longPrompts = prompts.some((p) => p.length > PROMPT_CLAMP_CHARS);
  const longCaption = isLongText(reel.caption);
  let at = 0;
  return (
    <div className="jn-reel">
      <p className="jn-reel__meta">Reel · 9:16 · {total}s</p>
      <p className="jn-reel__hook">{reel.hook}</p>

      {reel.aroll?.length ? (
        <section className="jn-reel__part" aria-label="A-roll">
          <p className="jn-reel__label">A-roll · say this</p>
          <ol className="jn-shots">
            {reel.aroll.map((a, i) => {
              const start = at;
              at += a.seconds;
              return (
                <ShotRow
                  // biome-ignore lint/suspicious/noArrayIndexKey: lines are a fixed, ordered list
                  key={i}
                  label={clock(start)}
                  text={a.line}
                  clamp={false}
                />
              );
            })}
          </ol>
        </section>
      ) : null}

      {reel.broll?.length ? (
        <section className="jn-reel__part" aria-label="B-roll">
          <p className="jn-reel__label">B-roll</p>
          <ol className="jn-shots">
            {reel.broll.map((b, i) => (
              <ShotRow
                // biome-ignore lint/suspicious/noArrayIndexKey: shots are a fixed, ordered list
                key={i}
                label={`${i + 1} · ${b.seconds}s`}
                tag={b.source === "ai" ? "AI" : "Film"}
                text={b.onScreenText ? `${b.shot} · “${b.onScreenText}”` : b.shot}
                sub={b.source === "ai" ? b.prompt : undefined}
                clamp={!full}
              />
            ))}
          </ol>
        </section>
      ) : null}

      {shots.length ? (
        <ol className="jn-shots">
          {shots.map((s, i) => (
            <ShotRow
              // biome-ignore lint/suspicious/noArrayIndexKey: shots are a fixed, ordered list
              key={i}
              label={`${i + 1} · ${s.seconds}s`}
              text={s.onScreenText ? `“${s.onScreenText}”` : undefined}
              sub={s.prompt}
              clamp={!full}
            />
          ))}
        </ol>
      ) : null}

      {longPrompts ? (
        <button type="button" className="jn-more" onClick={() => setFull((v) => !v)}>
          {full ? "Show less" : "Show full prompts"}
        </button>
      ) : null}

      <dl className="jn-reel__rows">
        {reel.audio ? (
          <>
            <dt>Audio</dt>
            <dd>{reel.audio}</dd>
          </>
        ) : null}
        <dt>Caption</dt>
        <dd>
          <p className={cx("jn-reel__caption", longCaption && !fullCaption && "is-clamped")}>
            {reel.caption}
          </p>
          {longCaption ? (
            <button type="button" className="jn-more" onClick={() => setFullCaption((v) => !v)}>
              {fullCaption ? "Show less" : "Show all"}
            </button>
          ) : null}
        </dd>
        {reel.references?.length ? (
          <>
            <dt>Like</dt>
            <dd>
              <ul className="jn-refs">
                {reel.references.map((r, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: references are a fixed list
                  <li key={i}>
                    <a
                      className="jn-ref"
                      href={r.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={r.why}
                      onClick={(e) => {
                        e.preventDefault();
                        onReference?.(i);
                      }}
                    >
                      {r.title}
                      <span aria-hidden> ↗</span>
                    </a>
                    {r.why ? <span className="jn-ref__why">{r.why}</span> : null}
                  </li>
                ))}
              </ul>
            </dd>
          </>
        ) : null}
      </dl>
    </div>
  );
}

/**
 * Make this Reel, step by step: cost check → "Uses about N credits" + Make it / Cancel → making
 * (the card checks every few seconds) → Watch Reel. June makes it on the creator's own Higgsfield
 * account; without a connection it offers Connect Higgsfield (the June dashboard).
 */
export function ReelActions({
  fire,
  draftId,
  caption,
  canMake,
  state,
  videoUrl,
  copied,
  disabled,
}: {
  /** Fires a card action (PostCard passes the renderer's trigger). */
  fire: (name: string, params: Record<string, unknown>) => void;
  draftId: string;
  caption: string;
  /** False when every B-roll shot is filmed: nothing for Higgsfield to make. */
  canMake: boolean;
  state: ReelUi | undefined;
  videoUrl: string | null;
  copied: boolean;
  disabled: boolean;
}) {
  const copy = (
    <Pill
      variant="soft"
      disabled={disabled}
      done={copied}
      onClick={() => fire("CopyForIG", { draftId, caption, open: false })}
    >
      {copied ? "Copied" : "Copy caption"}
    </Pill>
  );
  const step = videoUrl ? "done" : (state?.step ?? "idle");

  if (step === "done") {
    const more = state?.step === "done" ? (state.videoUrls ?? []).slice(1) : [];
    return (
      <div className="jn-reelstep">
        <div className="jn-pair">
          <Pill
            variant="primary"
            disabled={disabled}
            onClick={() => fire("WatchReel", { draftId })}
          >
            {more.length ? "Watch clip 1" : "Watch Reel"} <span aria-hidden>↗</span>
          </Pill>
          {copy}
        </div>
        {more.length ? (
          <div className="jn-clips">
            {more.map((_, i) => (
              <button
                // biome-ignore lint/suspicious/noArrayIndexKey: clips are a fixed, ordered list
                key={i}
                type="button"
                className="jn-more"
                disabled={disabled}
                onClick={() => fire("WatchReel", { draftId, index: i + 1 })}
              >
                Clip {i + 2} ↗
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );
  }
  if (!canMake) {
    return (
      <div className="jn-reelstep">
        <p className="jn-reelstep__line">You film this one. June planned every shot.</p>
        <Pill
          variant="primary"
          disabled={disabled}
          done={copied}
          onClick={() => fire("CopyForIG", { draftId, caption, open: false })}
        >
          {copied ? "Copied" : "Copy caption"}
        </Pill>
      </div>
    );
  }
  if (state?.step === "confirm") {
    const cost =
      state.credits !== null
        ? `Uses about ${state.credits} Higgsfield credits`
        : "Higgsfield shows the credit cost on your account";
    return (
      <div className="jn-reelstep" aria-live="polite">
        <p className="jn-reelstep__line">
          {cost}
          {state.clips && state.clips > 1
            ? ` · ${state.clips} clips, ${state.seconds ?? 0}s`
            : state.seconds
              ? ` · ${state.seconds}s video`
              : ""}
        </p>
        <div className="jn-pair">
          <Pill
            variant="primary"
            disabled={disabled}
            onClick={() => fire("ConfirmReel", { draftId })}
          >
            Make it
          </Pill>
          <Pill variant="soft" disabled={disabled} onClick={() => fire("CancelReel", { draftId })}>
            Cancel
          </Pill>
        </div>
      </div>
    );
  }
  if (state?.step === "making" || state?.step === "starting") {
    return (
      <div className="jn-reelstep" aria-live="polite">
        <p className="jn-reelstep__line jn-reelstep__line--busy" role="status">
          <span className="jn-bounce" aria-hidden>
            <span />
            <span />
            <span />
          </span>
          {state.step === "starting" ? "Starting your Reel…" : "Making your Reel… usually 1–3 min"}
        </p>
        {copy}
      </div>
    );
  }
  if (state?.step === "slow") {
    return (
      <div className="jn-reelstep" aria-live="polite">
        <p className="jn-reelstep__line">Still working. Check your June dashboard in a bit.</p>
        <div className="jn-pair">
          <Pill variant="primary" disabled={disabled} onClick={() => fire("OpenDashboard", {})}>
            Open dashboard <span aria-hidden>↗</span>
          </Pill>
          {copy}
        </div>
      </div>
    );
  }
  if (state?.step === "connect") {
    return (
      <div className="jn-reelstep" aria-live="polite">
        <p className="jn-reelstep__line">Reels are made on your Higgsfield account.</p>
        <div className="jn-pair">
          <Pill
            variant="primary"
            disabled={disabled}
            onClick={() => fire("ConnectHiggsfield", { draftId })}
          >
            Connect Higgsfield <span aria-hidden>↗</span>
          </Pill>
          {copy}
        </div>
      </div>
    );
  }
  const checking = state?.step === "checking";
  return (
    <div className="jn-reelstep" aria-live="polite">
      {state?.step === "failed" ? (
        <p className="jn-reelstep__line">
          <span className="jn-sdot jn-sdot--outline" aria-hidden />
          {state.reason}
        </p>
      ) : null}
      <div className="jn-pair">
        <Pill
          variant="primary"
          disabled={disabled || checking}
          onClick={() => fire("MakeReel", { draftId })}
        >
          {checking ? "Checking cost…" : state?.step === "failed" ? "Try again" : "Make this Reel"}
        </Pill>
        {copy}
      </div>
    </div>
  );
}

function PostCardView(props: {
  draftId: string;
  xText: string;
  igCaption: string;
  trend: string;
  why: string;
  score: number;
  reel?: unknown;
}) {
  const fire = useFire();
  const streaming = useIsStreaming();
  const view = useCardView();
  const [tab, setTab] = useState<"x" | "ig">("x");
  const [settled, setSettled] = useState<TweakHow | null>(null);
  const [removed, setRemoved] = useState(false);
  const state = view.idea(props.draftId);
  const saved = view.draft(props.draftId);
  // The saved draft's plan (server data) first; the layout's own prop for previews.
  const reel = saved?.reel ?? ReelPlan.safeParse(props.reel).data ?? null;
  const caption = reel?.caption ?? props.igCaption;
  const disabled = streaming || view.preview;
  // An idea is only for the creator's platforms: X when it has text, Instagram when it has a Reel
  // (or an older caption). With one platform there is nothing to switch.
  const hasX = Boolean(props.xText);
  const hasIg = Boolean(reel || props.igCaption);
  const onX = hasX && hasIg ? tab === "x" : hasX || !hasIg;
  const solo = hasX !== hasIg;
  const handle = onX
    ? (view.creator.x ?? view.creator.instagram)
    : (view.creator.instagram ?? view.creator.x);

  // Spicier/Shorter: shimmer while Claude rewrites; the new version arrives as a new card.
  const rewriting = state.tweaked !== undefined && settled !== state.tweaked;
  useEffect(() => {
    const how = state.tweaked;
    if (!how) return;
    const timer = setTimeout(() => setSettled(how), REWRITE_MS);
    return () => clearTimeout(timer);
  }, [state.tweaked]);

  // Skip: after the fly-out, leave the layout (the Deck removes the slide too).
  useEffect(() => {
    if (!state.killed) return;
    const timer = setTimeout(() => setRemoved(true), FLY_MS);
    return () => clearTimeout(timer);
  }, [state.killed]);

  const tweak = (how: TweakHow) => fire("Tweak", { draftId: props.draftId, how });
  // Both segments carry their name, so the chosen platform is never ambiguous.
  // X is shown by its logo alone (the logo is its name); Instagram by its logo and name.
  const tabButton = (id: "x" | "ig", label: string, icon: ReactNode) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      aria-label={id === "x" ? label : undefined}
      className={cx("jn-tab", tab === id && "is-on")}
      onClick={() => setTab(id)}
    >
      {icon}
      {id === "x" ? null : label}
    </button>
  );

  let primary: ReactNode;
  if (onX) {
    primary = (
      <Pill
        variant="primary"
        disabled={disabled}
        done={state.opened}
        onClick={() => fire("PostOnX", { draftId: props.draftId, text: props.xText })}
      >
        {state.opened ? (
          "Opened in X"
        ) : (
          <>
            Post on <XLogo width={15} height={15} />
          </>
        )}
      </Pill>
    );
  } else if (reel) {
    primary = (
      <ReelActions
        fire={fire}
        draftId={props.draftId}
        caption={caption}
        canMake={reelHasAiVideo(reel)}
        state={state.reel}
        videoUrl={saved?.videoUrl ?? null}
        copied={state.copied === "ok"}
        disabled={disabled}
      />
    );
  } else {
    primary = (
      <Pill
        variant="ig"
        disabled={disabled}
        done={state.copied === "ok"}
        onClick={() => fire("CopyForIG", { draftId: props.draftId, caption: props.igCaption })}
      >
        {state.copied === "ok" ? "Copied. Paste it in Instagram" : "Copy for Instagram"}
      </Pill>
    );
  }

  return (
    <article
      className={cx("jn-idea", state.killed && "is-gone", rewriting && "is-rewriting")}
      aria-label="Post idea"
      aria-hidden={state.killed}
      hidden={removed}
      data-draft-id={props.draftId}
    >
      <div className="jn-idea__top">
        <div className="jn-switch">
          <span className="jn-switch__label" aria-hidden>
            Post to
          </span>
          {solo ? (
            <div className="jn-tabs">
              {onX ? (
                <span className="jn-tab is-on" role="img" aria-label="X">
                  <XLogo width={15} height={15} />
                </span>
              ) : (
                <span className="jn-tab is-on">
                  <InstagramLogo width={16} height={16} />
                  Instagram
                </span>
              )}
            </div>
          ) : (
            <div className="jn-tabs" role="tablist" aria-label="Post to">
              {tabButton("x", "X", <XLogo width={15} height={15} />)}
              {tabButton("ig", "Instagram", <InstagramLogo width={16} height={16} />)}
            </div>
          )}
        </div>
        <VibeView score={props.score} />
      </div>

      <div className="jn-idea__body" role="tabpanel">
        {onX ? (
          <XPostPreview text={props.xText} handle={handle} />
        ) : reel ? (
          <ReelPlanView
            reel={reel}
            onReference={(index) => fire("OpenReference", { draftId: props.draftId, index })}
          />
        ) : (
          <CaptionPreview text={props.igCaption} handle={handle} />
        )}
        {rewriting && state.tweaked ? (
          <p className="jn-rewriting" role="status">
            <span className="jn-sdot jn-sdot--outline" aria-hidden />
            {REWRITE_LABEL[state.tweaked]}
          </p>
        ) : null}
      </div>

      <dl className="jn-facts">
        <dt>Trend</dt>
        <dd title={props.trend}>
          <span className="jn-facts__trend">{trendLabel(props.trend)}</span>
        </dd>
        {props.why ? (
          <>
            <dt>Why</dt>
            <dd className="jn-why">{props.why}</dd>
          </>
        ) : null}
      </dl>

      <div className="jn-idea__actions">
        {!onX && state.copied === "manual" ? <CopyBox text={caption} /> : null}
        {primary}
        {onX && state.opened ? (
          <p className="jn-note">June will check how it did next time.</p>
        ) : null}

        <div className="jn-chips">
          <Pill
            variant="soft"
            disabled={disabled}
            done={state.tweaked === "spicier"}
            onClick={() => tweak("spicier")}
          >
            Spicier
          </Pill>
          <Pill
            variant="soft"
            disabled={disabled}
            done={state.tweaked === "shorter"}
            onClick={() => tweak("shorter")}
          >
            Shorter
          </Pill>
          <Pill
            variant="soft"
            disabled={disabled}
            label="Skip this idea"
            onClick={() => fire("KillIdea", { draftId: props.draftId })}
          >
            Skip
          </Pill>
        </div>
      </div>
    </article>
  );
}

const PostCard = defineComponent({
  name: "PostCard",
  description:
    "One ready-to-post idea: the exact X post, and Instagram as a Reel plan when reel is given (else the caption). Post on X, Make this Reel, Copy caption, Spicier, Shorter and Skip are built in.",
  props: z.object({
    draftId: z.string(),
    xText: z.string(),
    igCaption: z.string(),
    trend: z.string(),
    why: z.string(),
    score: z.number(),
    // The draft's reel object, copied as is (its shape is in june_show's input schema); the card
    // validates it with ReelPlan. Kept loose here so the layout prompt stays short.
    reel: z.record(z.string(), z.unknown()).optional(),
  }),
  component: ({ props }) => <PostCardView {...props} />,
});

// ---------- Deck ----------

function DeckView({
  items,
  renderNode,
}: {
  items: unknown[];
  renderNode: (node: unknown) => ReactNode;
}) {
  const view = useCardView();
  const track = useRef<HTMLDivElement>(null);
  const seen = useRef(new Set<string>());
  const [index, setIndex] = useState(0);
  const [gone, setGone] = useState<string[]>([]);
  const [toast, setToast] = useState(false);

  const list = items.filter(Boolean);
  const killedKey = list
    .map(draftIdOf)
    .filter((id): id is string => id !== null && view.idea(id).killed === true)
    .join(",");
  const visible = list.filter((n) => {
    const id = draftIdOf(n);
    return id === null || !gone.includes(id);
  });
  const count = visible.length;
  const current = Math.min(index, Math.max(0, count - 1));

  // A new Skip: let the card fly out, then drop its slide and say "Skipped".
  useEffect(() => {
    const fresh = killedKey.split(",").filter((id) => id && !seen.current.has(id));
    if (!fresh.length) return;
    for (const id of fresh) seen.current.add(id);
    const out = setTimeout(() => {
      setGone((g) => [...g, ...fresh]);
      setToast(true);
    }, FLY_MS);
    const hide = setTimeout(() => setToast(false), FLY_MS + 1800);
    return () => {
      clearTimeout(out);
      clearTimeout(hide);
    };
  }, [killedKey]);

  const step = useCallback(() => {
    const el = track.current;
    const slide = el?.firstElementChild as HTMLElement | null;
    if (!el || !slide) return 0;
    const gap = Number.parseFloat(getComputedStyle(el).columnGap) || 0;
    return slide.offsetWidth + gap;
  }, []);

  const go = (to: number) => {
    const el = track.current;
    const next = Math.max(0, Math.min(count - 1, to));
    if (!el) return;
    el.scrollTo({ left: next * step(), behavior: reducedMotion() ? "auto" : "smooth" });
    setIndex(next);
  };

  const onScroll = () => {
    const el = track.current;
    const w = step();
    if (el && w) setIndex(Math.round(el.scrollLeft / w));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight") go(current + 1);
    else if (e.key === "ArrowLeft") go(current - 1);
    else return;
    e.preventDefault();
  };

  // Every idea skipped: the deck leaves; the card shows "All clear" (App.tsx).
  if (count === 0) return null;

  return (
    <section className="jn-deck" aria-roledescription="carousel" aria-label="Post ideas">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the focusable scroll track takes arrow keys (APG carousel) */}
      <div
        ref={track}
        className="jn-deck__track"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the deck scrolls with arrow keys when focused
        tabIndex={0}
        onScroll={onScroll}
        onKeyDown={onKeyDown}
      >
        {visible.map((node, i) => (
          // biome-ignore lint/a11y/useSemanticElements: APG carousel slides are role="group" divs
          <div
            key={draftIdOf(node) ?? i}
            className="jn-deck__slide"
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${count}`}
          >
            {renderNode(node)}
          </div>
        ))}
      </div>
      {count > 1 ? (
        <div className="jn-deck__nav">
          <button
            type="button"
            className="jn-round jn-round--prev"
            aria-label="Previous idea"
            disabled={current === 0}
            onClick={() => go(current - 1)}
          >
            <ChevronRight width={18} height={18} />
          </button>
          <span className="jn-dots" aria-hidden>
            {visible.map((node, i) => (
              <span key={draftIdOf(node) ?? i} className={cx("jn-dot", i === current && "is-on")} />
            ))}
          </span>
          <span className="jn-deck__count" aria-live="polite">
            {current + 1} of {count}
          </span>
          <button
            type="button"
            className="jn-round"
            aria-label="Next idea"
            disabled={current === count - 1}
            onClick={() => go(current + 1)}
          >
            <ChevronRight width={18} height={18} />
          </button>
        </div>
      ) : null}
      {toast ? (
        <p className="jn-toast" role="status">
          <span className="jn-sdot jn-sdot--outline" aria-hidden />
          Skipped
        </p>
      ) : null}
    </section>
  );
}

// ---------- RuleProposal ----------

const RULE_DONE: Record<string, string> = {
  accepted: "June will remember that.",
  rejected: "Got it. June won't suggest that again.",
};

function RuleProposalView({ observationKey, text }: { observationKey: string; text: string }) {
  const fire = useFire();
  const streaming = useIsStreaming();
  const view = useCardView();
  const state = view.rule(observationKey);
  const answer = (decision: RuleDecision) => fire("AnswerRule", { observationKey, text, decision });
  const done = state === "accepted" || state === "rejected";
  const busy = state === "saving";
  const disabled = streaming || view.preview || busy;

  if (done) {
    return (
      <section className="jn-rule is-done" aria-live="polite">
        <p className="jn-rule__done">
          <span className={cx("jn-sdot", state === "rejected" && "jn-sdot--outline")} aria-hidden />
          {RULE_DONE[state]}
        </p>
      </section>
    );
  }
  return (
    <section className="jn-rule" aria-live="polite" aria-busy={busy}>
      <p className="jn-rule__eyebrow">June noticed</p>
      <p className="jn-rule__text">{text}</p>
      {state === "error" ? (
        <p className="jn-rule__error">
          <span className="jn-sdot jn-sdot--outline" aria-hidden />
          Couldn't save that. Try again.
        </p>
      ) : null}
      <div className="jn-rule__actions">
        <Pill variant="soft" disabled={disabled} onClick={() => answer("accept")}>
          {busy ? "Saving…" : "Keep it"}
        </Pill>
        <Pill variant="ghost" disabled={disabled} onClick={() => answer("reject")}>
          Nah
        </Pill>
      </div>
    </section>
  );
}

const RuleProposal = defineComponent({
  name: "RuleProposal",
  description:
    'The "June noticed" card: one rule backed by the creator\'s numbers, with Keep it / Nah. At most one per card.',
  props: z.object({
    observationKey: z.string(),
    text: z.string(),
  }),
  component: ({ props }) => <RuleProposalView {...props} />,
});

// ---------- ProfileCard ----------

type ProfileAnswers = Omit<ProfileDraft, "evidence">;

function rhythmLine(c: ProfileDraft["cadence"]): string {
  if (!c || (c.x === undefined && c.instagram === undefined)) return "Not set yet";
  return cadenceLine({ x: c.x ?? 0, instagram: c.instagram ?? 0 });
}

function toneLine(tone: ProfileDraft["tone"]): string {
  return tone?.length ? tone.map((t) => TONE_LABEL[t]).join(", ") : "Not set yet";
}

/** Tap choice (goal, tone, platform, cadence): outline pill, chosen = ink border on a grey fill. */
function Choice({
  on,
  onClick,
  children,
  disabled,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={cx("jn-choice", on && "is-on")}
      aria-pressed={on}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

/** The edit form: text for topics and audience, tap choices for the rest. */
export function ProfileEditor({
  initial,
  disabled,
  onSave,
  onCancel,
}: {
  initial: ProfileAnswers;
  disabled: boolean;
  onSave: (answers: ProfileAnswers) => void;
  onCancel: () => void;
}) {
  const [a, setA] = useState<ProfileAnswers>(initial);
  const tone = a.tone ?? [];
  const toggleTone = (t: (typeof TONES)[number]) =>
    setA((v) => {
      const now = v.tone ?? [];
      const next = now.includes(t) ? now.filter((x) => x !== t) : [...now, t].slice(0, 4);
      return { ...v, tone: next.length ? next : undefined };
    });
  const valid = a.topics.trim().length >= 2;
  return (
    <form
      className="jn-pedit"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSave({ ...a, topics: a.topics.trim(), audience: a.audience?.trim() ?? "" });
      }}
    >
      <label className="jn-field">
        <span className="jn-field__label">Posts about</span>
        <input
          className="jn-input"
          value={a.topics}
          maxLength={200}
          onChange={(e) => setA({ ...a, topics: e.target.value })}
        />
      </label>
      <label className="jn-field">
        <span className="jn-field__label">For</span>
        <input
          className="jn-input"
          value={a.audience ?? ""}
          maxLength={160}
          placeholder="Who it's for"
          onChange={(e) => setA({ ...a, audience: e.target.value })}
        />
      </label>
      <fieldset className="jn-field">
        <legend className="jn-field__label">Goal</legend>
        <div className="jn-choices">
          {GOALS.map((g) => (
            <Choice key={g} on={a.goal === g} onClick={() => setA({ ...a, goal: g })}>
              {GOAL_LABEL[g]}
            </Choice>
          ))}
        </div>
      </fieldset>
      <fieldset className="jn-field">
        <legend className="jn-field__label">Posts a week on X</legend>
        <div className="jn-choices">
          {X_CADENCE.map((n) => (
            <Choice
              key={n}
              on={a.cadence?.x === n}
              onClick={() => setA({ ...a, cadence: { ...a.cadence, x: n } })}
            >
              {n}
            </Choice>
          ))}
        </div>
      </fieldset>
      <fieldset className="jn-field">
        <legend className="jn-field__label">Reels a week</legend>
        <div className="jn-choices">
          {IG_CADENCE.map((n) => (
            <Choice
              key={n}
              on={a.cadence?.instagram === n}
              onClick={() => setA({ ...a, cadence: { ...a.cadence, instagram: n } })}
            >
              {n}
            </Choice>
          ))}
        </div>
      </fieldset>
      <fieldset className="jn-field">
        <legend className="jn-field__label">Sounds (up to 4)</legend>
        <div className="jn-choices">
          {TONES.map((t) => (
            <Choice
              key={t}
              on={tone.includes(t)}
              disabled={!tone.includes(t) && tone.length >= 4}
              onClick={() => toggleTone(t)}
            >
              {TONE_LABEL[t]}
            </Choice>
          ))}
        </div>
      </fieldset>
      <fieldset className="jn-field">
        <legend className="jn-field__label">Mostly on</legend>
        <div className="jn-choices">
          {MAIN_PLATFORMS.map((m) => (
            <Choice
              key={m}
              on={a.mainPlatform === m}
              onClick={() => setA({ ...a, mainPlatform: m })}
            >
              {PLATFORM_LABEL[m]}
            </Choice>
          ))}
        </div>
      </fieldset>
      <div className="jn-pair">
        <button type="submit" className="jn-btn jn-btn--primary" disabled={disabled || !valid}>
          Save
        </button>
        <Pill variant="soft" disabled={disabled} onClick={onCancel}>
          Cancel
        </Pill>
      </div>
    </form>
  );
}

/** "What June learned about you": the profile Claude filled from the creator's posts. */
export function ProfileView({
  profile,
  state,
  disabled,
  fire,
}: {
  profile: ProfileDraft;
  state: ProfileState;
  disabled: boolean;
  fire: (name: string, params: Record<string, unknown>) => void;
}) {
  const { evidence, ...initial } = profile;
  const [answers, setAnswers] = useState<ProfileAnswers>(initial);
  const [editing, setEditing] = useState(false);
  const saving = state === "saving";
  const save = (a: ProfileAnswers, edited: boolean) => {
    setAnswers(a);
    setEditing(false);
    fire("SaveProfile", { answers: a, edited });
  };
  // Evidence describes what Claude saw; once the creator changes a field it no longer applies.
  const why = (key: keyof ProfileAnswers) =>
    JSON.stringify(answers[key] ?? null) === JSON.stringify(initial[key] ?? null)
      ? evidence?.[key]
      : undefined;
  const rows: [string, string, string | undefined][] = [
    ["Posts about", answers.topics, why("topics")],
    ["For", answers.audience?.trim() || "Not said yet", why("audience")],
    ["Goal", answers.goal ? GOAL_LABEL[answers.goal] : "Not set yet", why("goal")],
    ["Rhythm", rhythmLine(answers.cadence), why("cadence")],
    ["Sounds", toneLine(answers.tone), why("tone")],
    [
      "Mostly on",
      answers.mainPlatform ? PLATFORM_LABEL[answers.mainPlatform] : "Not set yet",
      why("mainPlatform"),
    ],
  ];
  return (
    <section className="jn-profile" aria-label="What June learned about you" aria-busy={saving}>
      <h3 className="jn-profile__title">What June learned about you</h3>
      {editing ? (
        <ProfileEditor
          initial={answers}
          disabled={disabled || saving}
          onSave={(a) => save(a, true)}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <>
          <dl className="jn-prows">
            {rows.map(([label, value, because]) => (
              <div key={label} className="jn-prow">
                <dt>{label}</dt>
                <dd>
                  <span className="jn-prow__value">{value}</span>
                  {because ? <span className="jn-prow__why">{because}</span> : null}
                </dd>
              </div>
            ))}
          </dl>
          {state === "saved" ? (
            <p className="jn-profile__done" role="status">
              <span className="jn-sdot" aria-hidden />
              Saved. June will use this.
            </p>
          ) : (
            <>
              {state === "error" ? (
                <p className="jn-rule__error">
                  <span className="jn-sdot jn-sdot--outline" aria-hidden />
                  Couldn't save that. Try again.
                </p>
              ) : null}
              <div className="jn-pair">
                <Pill
                  variant="primary"
                  disabled={disabled || saving}
                  onClick={() => save(answers, false)}
                >
                  {saving ? "Saving…" : "Looks right"}
                </Pill>
                <Pill variant="soft" disabled={disabled || saving} onClick={() => setEditing(true)}>
                  Edit
                </Pill>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

const ProfileCard = defineComponent({
  name: "ProfileCard",
  description:
    "What June learned about the creator from their posts (june_show `profile`), with Looks right / Edit built in. Put it right after CardHeader.",
  props: z.object({
    // The ProfileDraft object, copied as is (its shape is in june_show's input schema).
    profile: z.record(z.string(), z.unknown()),
  }),
  component: ({ props }) => {
    const fire = useFire();
    const streaming = useIsStreaming();
    const view = useCardView();
    const profile = ProfileDraft.safeParse(props.profile).data;
    if (!profile) return null;
    return (
      <ProfileView
        profile={profile}
        state={view.profile}
        disabled={streaming || view.preview}
        fire={fire}
      />
    );
  },
});

// ---------- Library ----------

export const juneLibrary = createLibrary({
  root: "Stack",
  components: [
    Stack,
    CardHeader,
    ProfileCard,
    RuleProposal,
    PostCard,
    TrendChip,
    ScoreBadge,
    Text,
    Button,
  ],
  componentGroups: [
    {
      name: "Card",
      components: ["Stack", "CardHeader", "ProfileCard", "RuleProposal", "PostCard"],
      notes: [
        "- A card is root = Stack([header, rule, idea1, idea2, idea3]): one CardHeader, at most one RuleProposal, then 1-3 PostCards side by side (they show as a swipeable deck).",
        "- PostCard already has its buttons. Do not add Buttons for posting, copying, tweaking or skipping.",
      ],
    },
    {
      name: "Extras",
      components: ["TrendChip", "ScoreBadge", "Text", "Button"],
      notes: ["- Use Text for short labels such as days in a week plan."],
    },
  ],
  actions: [...juneActions],
});

export type JuneLibrary = typeof juneLibrary;
