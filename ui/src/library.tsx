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
import { juneActions, type RuleDecision, type TweakHow } from "./actions";
import { useCardView } from "./card-context";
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
/** X counts up to 280; June shows the count only when a post gets close. */
const X_COUNT_FROM = 260;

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

function PostCardView(props: {
  draftId: string;
  xText: string;
  igCaption: string;
  trend: string;
  why: string;
  score: number;
}) {
  const fire = useFire();
  const streaming = useIsStreaming();
  const view = useCardView();
  const [tab, setTab] = useState<"x" | "ig">("x");
  const [expanded, setExpanded] = useState(false);
  const [settled, setSettled] = useState<TweakHow | null>(null);
  const [removed, setRemoved] = useState(false);
  const state = view.idea(props.draftId);
  const disabled = streaming || view.preview;
  const onX = tab === "x";
  const text = onX ? props.xText : props.igCaption;
  const xLength = [...props.xText].length;
  const long = !onX && (text.length > CAPTION_CLAMP_CHARS || text.split("\n").length > 6);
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
  const tabButton = (id: "x" | "ig", label: string, icon: ReactNode) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      className={cx("jn-tab", tab === id && "is-on")}
      onClick={() => setTab(id)}
    >
      {icon}
      {label}
    </button>
  );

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
          <div className="jn-tabs" role="tablist" aria-label="Post to">
            {tabButton("x", "X", <XLogo width={13} height={13} />)}
            {tabButton("ig", "Instagram", <InstagramLogo width={16} height={16} />)}
          </div>
        </div>
        <VibeView score={props.score} />
      </div>

      <div className="jn-idea__who">
        <span className="jn-avatar" aria-hidden>
          {initialOf(handle)}
        </span>
        <span className="jn-idea__handle">{handle ? `@${handle}` : "You"}</span>
        <span className="jn-idea__when">· now</span>
      </div>

      <div className="jn-idea__body" role="tabpanel">
        <p className={cx("jn-idea__text", long && !expanded && "is-clamped")}>{text}</p>
        {long ? (
          <button type="button" className="jn-more" onClick={() => setExpanded((v) => !v)}>
            {expanded ? "Show less" : "Show all"}
          </button>
        ) : null}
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
          {onX && xLength > X_COUNT_FROM ? (
            <span className={cx("jn-count", xLength > 280 && "is-over")}>{xLength}/280</span>
          ) : null}
        </dd>
        {props.why ? (
          <>
            <dt>Why</dt>
            <dd className="jn-why">{props.why}</dd>
          </>
        ) : null}
      </dl>

      <div className="jn-idea__actions">
        {!onX && state.copied === "manual" ? <CopyBox text={props.igCaption} /> : null}
        {onX ? (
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
                Open in <XLogo width={15} height={15} />
              </>
            )}
          </Pill>
        ) : (
          <Pill
            variant="ig"
            disabled={disabled}
            done={state.copied === "ok"}
            onClick={() => fire("CopyForIG", { draftId: props.draftId, caption: props.igCaption })}
          >
            {state.copied === "ok" ? "Copied. Paste it in Instagram" : "Copy for Instagram"}
          </Pill>
        )}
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
    "One ready-to-post idea, shown like the real post, with X and Instagram tabs, how strong it is, the trend and why, plus Open in X / Copy for Instagram / Spicier / Shorter / Skip built in.",
  props: z.object({
    draftId: z.string(),
    xText: z.string(),
    igCaption: z.string(),
    trend: z.string(),
    why: z.string(),
    score: z.number(),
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

// ---------- Library ----------

export const juneLibrary = createLibrary({
  root: "Stack",
  components: [Stack, CardHeader, RuleProposal, PostCard, TrendChip, ScoreBadge, Text, Button],
  componentGroups: [
    {
      name: "Card",
      components: ["Stack", "CardHeader", "RuleProposal", "PostCard"],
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
