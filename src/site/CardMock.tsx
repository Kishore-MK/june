import type { ReactNode } from "react";
import s from "./landing.module.css";

type Idea = {
  net: "x" | "ig";
  text: string;
  why: string;
};

const IDEAS: Idea[] = [
  {
    net: "x",
    text: "Hot take: the best latte art is the one you drink before it gets cold. What\u2019s your 7am order?",
    why: "Your posts that end with a question get 2\u00d7 the replies.",
  },
  {
    net: "ig",
    text: "Saturday reset: one pour-over, one playlist, zero emails. Save this for your next slow morning.",
    why: "Slow-morning posts are up 40% in coffee this week.",
  },
  {
    net: "x",
    text: "I tried 5 oat milks in one week. Only one actually foams. Here\u2019s my ranking, worst to best.",
    why: "Rankings are your best-liked posts this month.",
  },
];

/**
 * A static, monochrome rendering of the June card inside a Claude chat: the creator's question, then
 * June's three ideas with their one-tap actions. Product, not illustration. Not interactive.
 */
export function CardMock() {
  return (
    <figure
      className={s.chat}
      role="img"
      aria-label="Example: you ask June what to post today. June answers with three ready-to-post ideas, two for X with an Open in X button and one for Instagram with a Copy for Instagram button."
    >
      <p className={s.userMsg}>June, what should I post today?</p>

      <div className={s.juneCard}>
        <div className={s.juneHead}>
          <JuneMark />
          <div className={s.juneHeadText}>
            <p className={s.juneTitle}>3 ideas for today</p>
            <p className={s.juneSub}>In your voice, from what worked this week</p>
          </div>
          <span className={s.juneHandle}>@mayabrews</span>
        </div>

        <ol className={s.ideas}>
          {IDEAS.map((idea, i) => (
            <li key={idea.text} className={s.idea} data-top={i === 0 ? "" : undefined}>
              <div className={s.ideaHead}>
                <span className={s.ideaNet}>
                  {idea.net === "x" ? <XLogo /> : <IgLogo />}
                  {idea.net === "x" ? "X" : "Instagram"}
                </span>
                <span className={s.ideaNum}>{i + 1} of 3</span>
              </div>
              <p className={s.ideaText}>{idea.text}</p>
              <p className={s.ideaWhy}>{idea.why}</p>
              {idea.net === "x" ? (
                <IdeaButton icon={<ArrowUpRight />}>Open in X</IdeaButton>
              ) : (
                <IdeaButton icon={<CopyGlyph />}>Copy for Instagram</IdeaButton>
              )}
            </li>
          ))}
        </ol>
      </div>

      <div className={s.composer}>
        <span>Reply to Claude…</span>
        <span className={s.composerSend}>
          <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
            <path
              d="M10 15.5v-11M5.5 9 10 4.5 14.5 9"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </div>
    </figure>
  );
}

function IdeaButton({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className={s.ideaBtn}>
      {children}
      {icon}
    </span>
  );
}

/** June's mark: a J in a black rounded square (same drawing as public/icon.svg). */
export function JuneMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      className={s.juneMark}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="64" height="64" rx="18" fill="currentColor" />
      <path
        d="M37 17v20.5a9 9 0 0 1-18 0"
        fill="none"
        stroke="var(--mark-ink, #fff)"
        strokeWidth="7"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ArrowUpRight() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path
        d="M6.5 13.5 13.5 6.5M7.5 6.5h6v6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CopyGlyph() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <rect
        x="7"
        y="7"
        width="9"
        height="9"
        rx="2.25"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M13 4.5H6.25A1.75 1.75 0 0 0 4.5 6.25V13"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function XLogo() {
  return (
    <svg className={s.logo} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.65l-5.21-6.82-5.97 6.82H1.68l7.73-8.84L1.25 2.25h6.83l4.71 6.23zm-1.16 17.52h1.83L7.08 4.13H5.12z"
      />
    </svg>
  );
}

export function IgLogo() {
  return (
    <svg className={s.logo} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="2.2">
        <rect x="3" y="3" width="18" height="18" rx="5.5" />
        <circle cx="12" cy="12" r="4.2" />
      </g>
      <circle cx="17.4" cy="6.6" r="1.3" fill="currentColor" />
    </svg>
  );
}
