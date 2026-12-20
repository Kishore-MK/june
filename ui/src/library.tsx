/**
 * June's OpenUI component library. The model (through june_ui_guide) and draftsToOpenUI write
 * OpenUI Lang against it; <Renderer library={juneLibrary}> draws it inside the MCP App.
 *
 * Props key order is the positional argument order in OpenUI Lang, so never reorder keys:
 * src/card/generated/openui.ts (prompt + JSON schema) is generated from this file, and a test
 * fails when it is stale. Regenerate with: scripts/dc npx tsx ui/scripts/gen-openui.ts
 *
 * No CSS imports here: the generator and the server-side tests load this file in plain Node.
 */
import {
  type ActionPlan,
  action,
  createLibrary,
  defineComponent,
  useIsStreaming,
  useTriggerAction,
} from "@openuidev/react-lang";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { juneActions, type RuleDecision, type TweakHow } from "./actions";
import { useCardView } from "./card-context";
import {
  Check,
  Chili,
  Close,
  Flame,
  InstagramLogo,
  Leaf,
  Lightbulb,
  Scissors,
  Sparkle,
  XLogo,
} from "./icons";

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
  if (score >= 5) return "warm";
  return "cool";
}

export function isEvergreen(topic: string): boolean {
  return topic.trim().toLowerCase() === "evergreen";
}

// ---------- Layout ----------

const Stack = defineComponent({
  name: "Stack",
  description:
    'Layout container and the root of every card. direction "column" (default) or "row"; gap "s", "m" (default) or "l".',
  props: z.object({
    children: z.array(z.any()),
    direction: z.enum(["column", "row"]).optional(),
    gap: z.enum(["s", "m", "l"]).optional(),
  }),
  component: ({ props, renderNode }) => (
    <div
      className={cx(
        "jn-stack",
        props.direction === "row" && "jn-stack--row",
        `jn-gap-${props.gap ?? "m"}`,
      )}
    >
      {renderNode(props.children)}
    </div>
  ),
});

const CardHeader = defineComponent({
  name: "CardHeader",
  description: "Card title with June's mark and an optional one-line subtitle. Put it first.",
  props: z.object({
    title: z.string(),
    subtitle: z.string().optional(),
  }),
  component: ({ props }) => (
    <header className="jn-header">
      <span className="jn-mark" aria-hidden>
        <Sparkle width={16} height={16} />
      </span>
      <div className="jn-header__text">
        <h2 className="jn-title">{props.title}</h2>
        {props.subtitle ? <p className="jn-subtitle">{props.subtitle}</p> : null}
      </div>
    </header>
  ),
});

const Text = defineComponent({
  name: "Text",
  description:
    'A short line of text. tone "body" (default), "muted", or "label" (small caps heading).',
  props: z.object({
    text: z.string(),
    tone: z.enum(["body", "muted", "label"]).optional(),
  }),
  component: ({ props }) => (
    <p className={cx("jn-text", `jn-text--${props.tone ?? "body"}`)}>{props.text}</p>
  ),
});

// ---------- Small pieces ----------

function TrendChipView({ topic, heat }: { topic: string; heat?: number | null }) {
  const evergreen = isEvergreen(topic);
  return (
    <span
      className={cx("jn-chip", evergreen ? "jn-chip--evergreen" : "jn-chip--trend")}
      title={heat != null ? `${topic} · heat ${Math.round(heat)}` : topic}
    >
      {evergreen ? <Leaf width={14} height={14} /> : <Flame width={14} height={14} />}
      <span className="jn-chip__label">{evergreen ? "Evergreen" : topic}</span>
    </span>
  );
}

const TrendChip = defineComponent({
  name: "TrendChip",
  description: 'The trend an idea rides, e.g. "#homecafe". "evergreen" shows a leaf.',
  props: z.object({
    topic: z.string(),
    heat: z.number().optional(),
  }),
  component: ({ props }) => <TrendChipView topic={props.topic} heat={props.heat} />,
});

function ScoreBadgeView({ score }: { score: number }) {
  const value = Math.max(0, Math.min(10, Math.round(score)));
  return (
    <span
      className={cx("jn-score", `jn-score--${scoreTone(value)}`)}
      style={{ "--jn-score": value } as CSSProperties}
      role="img"
      aria-label={`Score ${value} out of 10`}
      title="How well June thinks this will do for you"
    >
      <span className="jn-score__ring" aria-hidden />
      <span className="jn-score__num" aria-hidden>
        {value}
        <span className="jn-score__of">/10</span>
      </span>
    </span>
  );
}

const ScoreBadge = defineComponent({
  name: "ScoreBadge",
  description: "June's 1-10 confidence that an idea will do well for this creator.",
  props: z.object({ score: z.number() }),
  component: ({ props }) => <ScoreBadgeView score={props.score} />,
});

// ---------- Buttons ----------

function ActionButton({
  children,
  onClick,
  variant,
  disabled,
  done,
  label,
}: {
  children: ReactNode;
  onClick: () => void;
  variant: "x" | "ig" | "primary" | "secondary" | "ghost";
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
      <ActionButton
        variant={props.variant ?? "primary"}
        disabled={streaming || preview}
        onClick={() => void trigger(props.label, undefined, props.action as ActionPlan | undefined)}
      >
        {props.label}
      </ActionButton>
    );
  },
});

// ---------- PostCard ----------

const CAPTION_CLAMP_CHARS = 240;

function CopyBox({ text }: { text: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <div className="jn-copybox">
      <p className="jn-copybox__hint">
        Copying is blocked here. The caption is selected: press ⌘C or Ctrl+C, or press and hold.
      </p>
      <textarea
        ref={ref}
        className="jn-copybox__area"
        readOnly
        value={text}
        rows={Math.min(8, Math.max(3, text.split("\n").length))}
        onFocus={(e) => e.currentTarget.select()}
      />
    </div>
  );
}

/** How long the Kill collapse runs (styles.css .jn-collapse) before the idea leaves the layout. */
const COLLAPSE_MS = 340;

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
  const [removed, setRemoved] = useState(false);
  const state = view.idea(props.draftId);
  const number = view.ideaNumber(props.draftId);
  const disabled = streaming || view.preview;
  const xLength = [...props.xText].length;
  const caption = props.igCaption;
  const long = caption.length > CAPTION_CLAMP_CHARS || caption.split("\n").length > 6;

  // After the collapse, take the idea out of the layout so it leaves no gap.
  useEffect(() => {
    if (!state.killed) {
      setRemoved(false);
      return;
    }
    const timer = setTimeout(() => setRemoved(true), COLLAPSE_MS);
    return () => clearTimeout(timer);
  }, [state.killed]);

  const tweak = (how: TweakHow) => fire("Tweak", { draftId: props.draftId, how });
  const tabButton = (id: "x" | "ig", label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      className={cx("jn-seg__btn", tab === id && "is-on")}
      onClick={() => setTab(id)}
    >
      {label}
    </button>
  );

  return (
    <div
      className={cx("jn-collapse", state.killed && "is-gone")}
      aria-hidden={state.killed}
      hidden={removed}
    >
      <article
        className="jn-idea"
        aria-label={number ? `Idea ${number}` : "Post idea"}
        data-draft-id={props.draftId}
      >
        <div className="jn-idea__top">
          {number ? (
            <span className="jn-idea__num" aria-hidden>
              {number}
            </span>
          ) : null}
          <TrendChipView topic={props.trend} />
          <span className="jn-spacer" />
          <ScoreBadgeView score={props.score} />
        </div>

        <div className="jn-idea__bar">
          <div className="jn-seg" role="tablist" aria-label="Show the text for">
            {tabButton("x", "X post")}
            {tabButton("ig", "IG caption")}
          </div>
          {tab === "x" ? (
            <span className={cx("jn-count", xLength > 280 && "is-over")}>{xLength}/280</span>
          ) : null}
        </div>

        <div className="jn-idea__body" role="tabpanel">
          {tab === "x" ? (
            <p className="jn-post">{props.xText}</p>
          ) : (
            <>
              <p className={cx("jn-post", "jn-post--caption", long && !expanded && "is-clamped")}>
                {caption}
              </p>
              {long ? (
                <button type="button" className="jn-more" onClick={() => setExpanded((v) => !v)}>
                  {expanded ? "Show less" : "Show all"}
                </button>
              ) : null}
            </>
          )}
        </div>

        {props.why ? (
          <p className="jn-why">
            <Lightbulb width={15} height={15} />
            <span>{props.why}</span>
          </p>
        ) : null}

        {state.copied === "manual" ? <CopyBox text={caption} /> : null}

        <div className="jn-idea__foot">
          <div className="jn-actions">
            <ActionButton
              variant="x"
              disabled={disabled}
              done={state.opened}
              onClick={() => fire("PostOnX", { draftId: props.draftId, text: props.xText })}
            >
              {state.opened ? <Check /> : <XLogo />}
              {state.opened ? "Opened in X" : "Post on X"}
            </ActionButton>
            <ActionButton
              variant="ig"
              disabled={disabled}
              done={state.copied === "ok"}
              onClick={() => fire("CopyForIG", { draftId: props.draftId, caption })}
            >
              {state.copied === "ok" ? <Check /> : <InstagramLogo />}
              {state.copied === "ok" ? "Copied" : "Copy for IG"}
            </ActionButton>
          </div>

          <div className="jn-more-row">
            <ActionButton
              variant="ghost"
              disabled={disabled}
              done={state.tweaked === "spicier"}
              onClick={() => tweak("spicier")}
            >
              <Chili width={16} height={16} /> Spicier
            </ActionButton>
            <ActionButton
              variant="ghost"
              disabled={disabled}
              done={state.tweaked === "shorter"}
              onClick={() => tweak("shorter")}
            >
              <Scissors width={16} height={16} /> Shorter
            </ActionButton>
            <ActionButton
              variant="ghost"
              disabled={disabled}
              label="Remove this idea"
              onClick={() => fire("KillIdea", { draftId: props.draftId })}
            >
              <Close width={16} height={16} /> Kill
            </ActionButton>
          </div>
        </div>

        {state.tweaked ? (
          <p className="jn-tweaked" role="status">
            <Sparkle width={14} height={14} />
            Asked Claude for a {state.tweaked} version.
          </p>
        ) : null}
      </article>
    </div>
  );
}

const PostCard = defineComponent({
  name: "PostCard",
  description:
    "One ready-to-post idea with X and Instagram tabs, score, trend and why, plus Post on X / Copy for IG / Spicier / Shorter / Kill buttons built in.",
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

// ---------- RuleProposal ----------

const RULE_DONE: Record<string, string> = {
  accepted: "Saved. June will do this from now on.",
  rejected: "Got it. June won't suggest this again.",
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

  return (
    <section className={cx("jn-rule", done && "is-done")} aria-live="polite" aria-busy={busy}>
      <div className="jn-rule__main">
        <div className="jn-rule__head">
          <span className="jn-rule__icon" aria-hidden>
            <Sparkle width={13} height={13} />
          </span>
          <span className="jn-rule__eyebrow">June noticed</span>
        </div>
        <p className="jn-rule__text">{text}</p>
        {state === "error" ? (
          <p className="jn-rule__error">Couldn't save that. Try again.</p>
        ) : null}
      </div>
      {done ? (
        <p className="jn-rule__done">
          <Check width={16} height={16} /> {RULE_DONE[state]}
        </p>
      ) : (
        <div className="jn-rule__actions">
          <ActionButton variant="primary" disabled={disabled} onClick={() => answer("accept")}>
            {busy ? "Saving…" : "Yes, keep it"}
          </ActionButton>
          <ActionButton variant="secondary" disabled={disabled} onClick={() => answer("reject")}>
            No thanks
          </ActionButton>
        </div>
      )}
    </section>
  );
}

const RuleProposal = defineComponent({
  name: "RuleProposal",
  description:
    'The "June noticed…" strip: one rule backed by the creator\'s numbers, with Yes / No. At most one per card.',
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
        "- A card is root = Stack([header, ...]) with one CardHeader, at most one RuleProposal and 1-3 PostCards.",
        "- PostCard already has its buttons. Do not add Buttons for posting, copying, tweaking or killing.",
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
