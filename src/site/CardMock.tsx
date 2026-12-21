import s from "./landing.module.css";
import { SunMark } from "./SunMark";

/**
 * A static illustration of the June card inside a Claude chat, matching the "soft social" card:
 * one idea at a time, shown the way the post will look. Not interactive.
 */
export function CardMock() {
  return (
    <figure
      className={s.chat}
      role="img"
      aria-label="Example: you ask June what to post today. June shows a ready-to-post idea for X with a Post on X button and Spicier, Shorter and Skip options."
    >
      <div className={s.userMsg}>what should I post today?</div>

      <div className={s.mock}>
        <div className={s.greet}>
          <SunMark size={40} />
          <div>
            <p className={s.greetHi}>Hey @mayabrews 👋</p>
            <p className={s.greetSub}>
              3 posts <em className={s.accent}>ready</em> for today
            </p>
          </div>
        </div>

        <div className={s.deck}>
          <div className={s.peek} />
          <div className={s.idea}>
            <div className={s.ideaTop}>
              <div className={s.platforms}>
                <span className={`${s.platform} ${s.platformOn}`}>
                  <XLogo /> X
                </span>
                <span className={s.platform}>
                  <IgLogo /> Instagram
                </span>
              </div>
              <span className={`${s.chip} ${s.chipHot}`}>🔥 Hot pick</span>
            </div>

            <div className={s.author}>
              <span className={s.avatar}>MB</span>
              <span className={s.handle}>
                <strong>Maya Brews</strong> @mayabrews · now
              </span>
            </div>
            <p className={s.postText}>
              Hot take: the best latte art is the one you drink before it gets cold ☕️ What&rsquo;s
              your 7am order?
            </p>

            <div className={s.meta}>
              <span className={`${s.chip} ${s.chipInfo}`}>🔥 #homecafe</span>
            </div>
            <p className={s.reason}>💡 Your posts that end with a question get 2× the replies.</p>

            <span className={s.postBtn}>Post on 𝕏</span>
            <div className={s.tweaks}>
              <span className={s.tweak}>🌶️ Spicier</span>
              <span className={s.tweak}>✂️ Shorter</span>
              <span className={s.tweak}>👋 Skip</span>
            </div>
          </div>
        </div>

        <div className={s.pager}>
          <span className={s.dots}>
            <i data-on="" />
            <i />
            <i />
          </span>
          1 of 3
        </div>
      </div>
    </figure>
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
