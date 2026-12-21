import { IgLogo, XLogo } from "./CardMock";
import s from "./landing.module.css";

/**
 * Static product pieces for the landing page: a phone showing the June dashboard, and the line icons
 * for the trust row. Decorative where the surrounding text carries the meaning.
 */

/** Likes per day for the last 14 days; the highlighted bar is the best day. */
const BARS = [22, 30, 26, 41, 35, 28, 52, 38, 44, 33, 61, 47, 92, 58];
const BEST = BARS.indexOf(Math.max(...BARS));

const ROWS = [
  {
    net: "x",
    text: "Hot take: the best latte art is the one you drink…",
    value: "4.1K",
    note: "likes",
  },
  { net: "ig", text: "Saturday reset: one pour-over, one playlist…", value: "2.8K", note: "likes" },
  { net: "x", text: "I tried 5 oat milks in one week. Only one…", value: "1.9K", note: "likes" },
] as const;

/** The June dashboard on a phone: one big number, thin black bars, and the ideas that did best. */
export function DashboardMock() {
  return (
    <figure
      className={s.phone}
      role="img"
      aria-label="Example: the June dashboard on a phone. 12.8K likes from June ideas in the last 14 days, a bar chart by day, 9 of 21 ideas posted, and the top ideas with their likes."
    >
      <div className={s.phoneScreen}>
        <div className={s.phoneStatus}>
          <span>9:41</span>
          <span className={s.phoneIsland} />
          <span className={s.phoneBattery} />
        </div>

        <div className={s.dTop}>
          <p className={s.dTitle}>Your ideas</p>
          <span className={s.dSeg}>
            <b>14 days</b>
            <i>30 days</i>
          </span>
        </div>

        <div className={s.dCard}>
          <p className={s.dLabel}>Likes from June ideas</p>
          <p className={s.dBig}>12.8K</p>
          <div className={s.dBars}>
            {BARS.map((h, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed decorative series
                key={i}
                className={s.dBar}
                data-on={i === BEST ? "" : undefined}
                style={{ height: `${h}%` }}
              />
            ))}
          </div>
          <div className={s.dAxis}>
            <span>Dec 7</span>
            <span>Today</span>
          </div>
        </div>

        <div className={s.dPair}>
          <div className={s.dCard}>
            <p className={s.dLabel}>Posted</p>
            <p className={s.dMid}>
              9<small>/21</small>
            </p>
          </div>
          <div className={s.dCard}>
            <p className={s.dLabel}>Replies</p>
            <p className={s.dMid}>
              2.1<small>×</small>
            </p>
          </div>
        </div>

        <p className={s.dSection}>Top ideas</p>
        <ul className={s.dRows}>
          {ROWS.map((row) => (
            <li key={row.text} className={s.dRow}>
              <span className={s.dRowNet}>{row.net === "x" ? <XLogo /> : <IgLogo />}</span>
              <span className={s.dRowText}>{row.text}</span>
              <span className={s.dRowValue}>
                {row.value}
                <small>{row.note}</small>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/** A paper plane with a stroke through it: June never sends anything for you. */
export function NoPostIcon() {
  return (
    <svg className={s.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path {...stroke} d="M20.5 3.5 10 14M20.5 3.5l-6.5 17-4-6.5-6.5-4 17-6.5Z" />
      <path {...stroke} d="M3 3l18 18" />
    </svg>
  );
}

/** A closed lock: your X and Instagram passwords stay with you. */
export function LockIcon() {
  return (
    <svg className={s.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect {...stroke} x="4.5" y="10.5" width="15" height="10" rx="2.5" />
      <path {...stroke} d="M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.5v2" />
    </svg>
  );
}

/** A chat bubble: June lives in the Claude chat you already use. */
export function ChatIcon() {
  return (
    <svg className={s.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        {...stroke}
        d="M20.5 11.5c0 4.14-3.8 7.5-8.5 7.5-1.1 0-2.16-.18-3.13-.52L4 20l1.2-3.6A7 7 0 0 1 3.5 11.5C3.5 7.36 7.3 4 12 4s8.5 3.36 8.5 7.5Z"
      />
    </svg>
  );
}

/** A small check for list rows. */
export function CheckIcon() {
  return (
    <svg className={s.check} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path {...stroke} d="M4.5 10.5l3.5 3.5 7.5-8" />
    </svg>
  );
}

/** A right arrow for text links. */
export function ArrowRight() {
  return (
    <svg className={s.arrow} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path {...stroke} d="M4 10h12M11 5l5 5-5 5" />
    </svg>
  );
}
