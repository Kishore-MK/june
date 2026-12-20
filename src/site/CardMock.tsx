import s from "./landing.module.css";
import { SunMark } from "./SunMark";

type Idea = { score: number; trend: string; text: string };

const IDEAS: Idea[] = [
  {
    score: 9,
    trend: "#homecafe",
    text: "Hot take: the best latte art is the one you drink before it gets cold. What's your 7am order?",
  },
  {
    score: 8,
    trend: "#nospendmonth",
    text: "I skipped the coffee shop for a month and saved $112. My 4-step pour-over:",
  },
  { score: 7, trend: "#desksetup", text: "Rate my morning corner from 1 to 10. Be honest." },
];

/** A static illustration of the June card in a Claude chat. Not interactive. */
export function CardMock() {
  return (
    <figure
      className={s.chat}
      role="img"
      aria-label="Example: you ask June what to post today, and it shows 3 post ideas with scores and trends, plus a tip it learned from your posts."
    >
      <div className={s.userMsg}>what should I post today?</div>

      <div className={s.card}>
        <div className={s.cardHead}>
          <SunMark size={22} />
          <strong>June</strong>
          <span className={s.cardHeadNote}>3 picks for today</span>
        </div>

        {IDEAS.map((idea, i) => (
          <div key={idea.trend} className={s.idea} data-open={i === 0 ? "" : undefined}>
            <div className={s.ideaTop}>
              <span className={s.score}>
                {idea.score}
                <small>/10</small>
              </span>
              <span className={s.chip}>
                <span className={s.chipDot} />
                riding {idea.trend}
              </span>
            </div>
            <p className={s.ideaText}>{idea.text}</p>
            {i === 0 ? (
              <div className={s.actions}>
                <span className={s.actPrimary}>Post on X</span>
                <span className={s.act}>Copy for IG</span>
                <span className={s.act}>Spicier</span>
              </div>
            ) : null}
          </div>
        ))}

        <div className={s.noticed}>
          <p>
            <span className={s.spark}>✦</span> <strong>June noticed:</strong> end with a question{" "}
            <span className={s.nowrap}>
              <span className={s.arrow}>→</span> <strong className={s.lift}>2.1× likes</strong>
            </span>
          </p>
          <div className={s.yn}>
            <span className={s.yes}>Yes</span>
            <span className={s.no}>No</span>
          </div>
        </div>
      </div>
    </figure>
  );
}
