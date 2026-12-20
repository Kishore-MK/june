import Link from "next/link";
import { connection } from "next/server";
import { CardMock } from "@/site/CardMock";
import { CopyLine } from "@/site/CopyLine";
import { siteLinks } from "@/site/install";
import s from "@/site/landing.module.css";
import { StepEmoji } from "@/site/StepArt";
import { SunMark } from "@/site/SunMark";

const STEPS = [
  { emoji: "☀️", tone: "peach", title: "Add June", note: "Tap the button, then Connect." },
  {
    emoji: "💬",
    tone: "lilac",
    title: "Ask",
    note: "\u201cWhat should I post today?\u201d",
  },
  { emoji: "👆", tone: "mint", title: "Tap to post", note: "Pick one. Post it. Done." },
] as const;

const TRUST = [
  { icon: "🙅", text: "June never posts for you" },
  { icon: "🔑", text: "never asks for passwords" },
  { icon: "🔒", text: "your key is encrypted" },
];

export default async function Home() {
  // The install link must point at whichever deployment serves this request.
  await connection();
  const links = siteLinks();

  return (
    <div className={s.page}>
      <header className={s.nav}>
        <Link href="/" className={s.brand}>
          <SunMark size={32} />
          June
        </Link>
      </header>

      <main>
        <section className={s.hero}>
          <p className={s.hello}>👋 For creators on X and Instagram</p>
          <h1 className={s.title}>
            Your posting <em className={s.accent}>buddy</em>, inside Claude.
          </h1>
          <p className={s.sub}>
            3 ready-to-post ideas for X and Instagram every day, in your voice.
          </p>

          <a className={s.install} href={links.installLink} target="_blank" rel="noopener">
            <span className={s.installIcon} aria-hidden="true">
              <SunMark size={30} />
            </span>
            Add June to Claude
          </a>
          <p className={s.ctaNote}>Takes about a minute.</p>

          <div className={s.paste}>
            <p className={s.pasteLabel}>or paste this into Claude</p>
            <CopyLine text={links.setupSentence} />
          </div>
        </section>

        <section className={s.section} aria-labelledby="how">
          <h2 id="how" className={s.h2}>
            How it works
          </h2>
          <ol className={s.steps}>
            {STEPS.map((step, i) => (
              <li key={step.title} className={s.step}>
                <StepEmoji emoji={step.emoji} tone={step.tone} />
                <p className={s.stepTitle}>
                  <span className={s.stepNum}>{i + 1}</span>
                  {step.title}
                </p>
                <p className={s.stepNote}>{step.note}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className={s.section} aria-labelledby="see">
          <h2 id="see" className={s.h2}>
            What you&rsquo;ll see
          </h2>
          <CardMock />
        </section>

        <ul className={s.trust} aria-label="Your safety">
          {TRUST.map((t) => (
            <li key={t.text}>
              <span aria-hidden="true">{t.icon}</span>
              {t.text}
            </li>
          ))}
        </ul>
      </main>

      <footer className={s.footer}>
        <span className={s.footerBrand}>
          <SunMark size={20} />
          June
        </span>
        <Link href="/privacy">Privacy</Link>
        <span className={s.footerNote}>Built for Burn The Chat with OpenUI and Monid</span>
      </footer>
    </div>
  );
}
