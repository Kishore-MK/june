import { IgLogo, XLogo } from "./CardMock";
import s from "./landing.module.css";
import { SunMark } from "./SunMark";

/**
 * Small, static pieces of the real product, used as tile art on the landing page (the pattern of
 * product-fragment tiles from the references in plans/11-experience.md). Decorative: each tile's
 * caption carries the meaning, so the art is aria-hidden.
 */

/** Claude's "add connector" step, prefilled with June. */
export function ConnectArt() {
  return (
    <div className={s.artDialog} aria-hidden="true">
      <p className={s.artDialogTitle}>Add connector</p>
      <div className={s.artField}>
        <span className={s.artFieldLabel}>Name</span>
        <span className={s.artFieldValue}>
          <SunMark size={16} /> June
        </span>
      </div>
      <div className={s.artField}>
        <span className={s.artFieldLabel}>Your Monid key</span>
        <span className={s.artFieldValue}>••••••••••••</span>
      </div>
      <span className={s.artAdd}>Connect</span>
    </div>
  );
}

/** The one question a creator asks. */
export function AskArt() {
  return (
    <div className={s.artChat} aria-hidden="true">
      <span className={s.artBubble}>what should I post today?</span>
      <span className={s.artReply}>
        <SunMark size={22} />
        <span className={s.artTyping}>
          <i />
          <i />
          <i />
        </span>
      </span>
    </div>
  );
}

/** A finished post with its one button. */
export function PostArt() {
  return (
    <div className={s.artPost} aria-hidden="true">
      <span className={s.artPostHead}>
        <span className={s.artAvatar}>MB</span>
        <span className={s.artPostWho}>
          <b>Maya Brews</b>
          <small>@mayabrews</small>
        </span>
        <span className={s.artPostX}>
          <XLogo />
        </span>
      </span>
      <span className={s.artPostText}>
        Hot take: the best latte art is the one you drink before it gets cold ☕
      </span>
      <span className={s.artPostBtn}>Post on X</span>
    </div>
  );
}

/** What is hot in the creator's niche today, from X and Instagram. */
export function TrendArt() {
  return (
    <div className={s.artTrends} aria-hidden="true">
      <span className={s.artTrend} data-tone="hot">
        <IgLogo /> #homecafe <em>🔥 rising</em>
      </span>
      <span className={s.artTrend} data-tone="info">
        <XLogo /> latte art <em>12k likes</em>
      </span>
      <span className={s.artTrend} data-tone="steady">
        <IgLogo /> 7am routine <em>steady</em>
      </span>
    </div>
  );
}

/** A pattern June found in the creator's own numbers. */
export function LearnArt() {
  return (
    <div className={s.artLearn} aria-hidden="true">
      <span className={s.artBars}>
        <span className={s.artBar} style={{ height: "38%" }}>
          <small>other posts</small>
        </span>
        <span className={s.artBar} data-on style={{ height: "86%" }}>
          <small>with a question</small>
        </span>
      </span>
      <span className={s.artInsight}>
        💡 Your posts that end with a question get 2× the replies
      </span>
    </div>
  );
}

/** June's hard limits, shown as settings that cannot be switched on. */
export function ControlArt() {
  return (
    <div className={s.artSettings} aria-hidden="true">
      <span className={s.artSetting}>
        Posts for me
        <span className={s.artToggle} />
      </span>
      <span className={s.artSetting}>
        Asks for passwords
        <span className={s.artToggle} />
      </span>
      <span className={s.artSetting}>
        Key encrypted
        <span className={s.artToggle} data-on />
      </span>
    </div>
  );
}
