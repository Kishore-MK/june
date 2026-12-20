import s from "./landing.module.css";
import { SunMark } from "./SunMark";

/** Tiny decorative visuals for the three setup steps. Each step's caption carries the meaning. */

export function StepAddArt() {
  return (
    <div className={s.art} aria-hidden="true">
      <div className={s.miniDialog}>
        <span className={s.miniLabel}>Add custom connector</span>
        <span className={s.miniField}>June</span>
        <div className={s.miniRow}>
          <span className={s.miniBtnPrimary}>
            Add
            <span className={s.tap} />
          </span>
          <span className={s.miniArrow}>→</span>
          <span className={s.miniBtn}>Connect</span>
        </div>
      </div>
    </div>
  );
}

export function StepKeyArt() {
  return (
    <div className={s.art} aria-hidden="true">
      <div className={s.miniDialog}>
        <span className={s.miniLabel}>Paste your Monid key</span>
        <span className={`${s.miniField} ${s.miniKey}`}>
          mk_live_••••••••
          <span className={s.caret} />
        </span>
        <div className={s.miniRow}>
          <span className={s.miniBtnPrimary}>Connect June</span>
        </div>
      </div>
    </div>
  );
}

export function StepAskArt() {
  return (
    <div className={s.art} aria-hidden="true">
      <div className={s.miniChat}>
        <span className={s.miniBubble}>what should I post today?</span>
        <span className={s.miniReply}>
          <SunMark size={18} />
          <span className={s.dots}>
            <i />
            <i />
            <i />
          </span>
        </span>
      </div>
    </div>
  );
}
