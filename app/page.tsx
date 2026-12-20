import Link from "next/link";
import { connection } from "next/server";
import { CardMock } from "@/site/CardMock";
import { CopyLine } from "@/site/CopyLine";
import { siteLinks } from "@/site/install";
import s from "@/site/landing.module.css";
import { StepAddArt, StepAskArt, StepKeyArt } from "@/site/StepArt";
import { SunMark } from "@/site/SunMark";

const FAQ = [
  {
    q: "What does it cost?",
    a: "Your Claude plan, plus your own Monid credit: about a cent a day. New Monid accounts get $1 free.",
  },
  { q: "Does June post for me?", a: "Never. You tap Post." },
  { q: "Do you need my passwords?", a: "No. Only your public handles." },
  { q: "ChatGPT?", a: "Works where ChatGPT allows custom apps. More coming." },
];

function InstallButton({ href }: { href: string }) {
  return (
    <a className={s.install} href={href} target="_blank" rel="noopener">
      <span className={s.installIcon} aria-hidden="true">
        <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <path
            d="M10 4.5v11M4.5 10h11"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
      </span>
      Add June to Claude
    </a>
  );
}

export default async function Home() {
  // The install link must point at whichever deployment serves this request.
  await connection();
  const links = siteLinks();

  return (
    <div className={s.page}>
      <main>
        <section className={s.hero}>
          <div className={s.heroCopy}>
            <p className={s.eyebrow}>
              <SunMark size={22} />
              For creators on X and Instagram
            </p>
            <h1 className={s.title}>
              June
              <span className={s.titleSun} aria-hidden="true" />
            </h1>
            <p className={s.tagline}>
              Your posting buddy, <span className={s.taglineMark}>inside&nbsp;Claude.</span>
            </p>
            <p className={s.sub}>
              Ask what to post today. Get 3 ready posts for X and Instagram, in your voice. June
              learns what works for you.
            </p>

            <div className={s.ctaBlock}>
              <InstallButton href={links.installLink} />
              <p className={s.ctaNote}>2 taps. About a minute.</p>
            </div>

            <div className={s.paste}>
              <p className={s.pasteLabel}>Or paste this into Claude:</p>
              <CopyLine text={links.setupSentence} />
            </div>
          </div>

          <div className={s.heroArt}>
            <CardMock />
          </div>
        </section>

        <section className={s.section} aria-labelledby="how">
          <h2 id="how" className={s.h2}>
            Three steps. That&rsquo;s it.
          </h2>
          <ol className={s.steps}>
            <li className={s.step}>
              <StepAddArt />
              <p className={s.stepText}>
                <span className={s.stepNum}>1</span>
                Tap Add, then Connect
              </p>
            </li>
            <li className={s.step}>
              <StepKeyArt />
              <p className={s.stepText}>
                <span className={s.stepNum}>2</span>
                Paste your Monid key
              </p>
              <a className={s.stepLink} href="https://app.monid.ai" target="_blank" rel="noopener">
                No key? Get one free
              </a>
            </li>
            <li className={s.step}>
              <StepAskArt />
              <p className={s.stepText}>
                <span className={s.stepNum}>3</span>
                Ask: what should I post today?
              </p>
            </li>
          </ol>
        </section>

        <section className={s.section} aria-labelledby="faq">
          <h2 id="faq" className={s.h2}>
            Quick answers
          </h2>
          <dl className={s.faq}>
            {FAQ.map((item) => (
              <div key={item.q} className={s.faqItem}>
                <dt>{item.q}</dt>
                <dd>{item.a}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className={s.final} aria-labelledby="final">
          <h2 id="final" className={s.finalTitle}>
            Your next post is one question away.
          </h2>
          <InstallButton href={links.installLink} />
        </section>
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
