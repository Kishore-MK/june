import s from "./landing.module.css";

type Tone = "peach" | "lilac" | "mint";

/** The emoji badge on each setup step. Decorative; the step's caption carries the meaning. */
export function StepEmoji({ emoji, tone }: { emoji: string; tone: Tone }) {
  return (
    <span className={s.stepEmoji} data-tone={tone} aria-hidden="true">
      {emoji}
    </span>
  );
}
