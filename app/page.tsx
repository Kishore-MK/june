import Link from "next/link";
import { connection } from "next/server";
import { CardMock } from "@/site/CardMock";
import { CopyLine } from "@/site/CopyLine";
import { siteLinks } from "@/site/install";
import s from "@/site/landing.module.css";
import { AskArt, ConnectArt, ControlArt, LearnArt, PostArt, TrendArt } from "@/site/Showcase";
import { SunMark } from "@/site/SunMark";

const STEPS = [
  {
    art: <ConnectArt />,
    tone: "peach",
    title: "Add June to Claude",
    note: "Tap the button, paste your Monid key once.",
  },
  {
    art: <AskArt />,
    tone: "lilac",
    title: "Ask like you\u2019d text a friend",
    note: "No prompts to learn, no dashboard.",
  },
  {
    art: <PostArt />,
    tone: "mint",
    title: "Pick one. Tap post.",
    note: "X opens with it ready. You hit send.",
  },
] as const;

const PERKS = [
  {
    art: <TrendArt />,
    title: "Rides what\u2019s trending",
    note: "Live from X and Instagram in your niche, through Monid.",
  },
  {
    art: <LearnArt />,
    title: "Learns what works for you",
    note: "From your real likes and replies, not guesses.",
  },
  {
    art: <ControlArt />,
    title: "You post. June never does.",
    note: "No passwords. Your key is encrypted.",
  },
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
        <Link href="/dashboard" className={s.navLink}>
          Your dashboard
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
            <span className={s.h2Soft}>Three taps. That&rsquo;s the whole app.</span>
          </h2>
          <ol className={s.tiles}>
            {STEPS.map((step, i) => (
              <li key={step.title} className={s.tile}>
                <div className={s.tileArt} data-tone={step.tone}>
                  {step.art}
                </div>
                <p className={s.tileStep}>0{i + 1}</p>
                <h3 className={s.tileTitle}>{step.title}</h3>
                <p className={s.tileNote}>{step.note}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className={s.section} aria-labelledby="see">
          <h2 id="see" className={s.h2}>
            One card, three ideas.
            <span className={s.h2Soft}>Right inside your Claude chat.</span>
          </h2>
          <div className={s.bento}>
            <div className={`${s.tile} ${s.tileHero}`}>
              <div className={s.tileArt} data-tone="sun">
                <CardMock />
              </div>
              <h3 className={s.tileTitle}>Ready to post, in your voice</h3>
              <p className={s.tileNote}>Swipe through, tweak with one tap, or skip.</p>
            </div>
            {PERKS.map((perk) => (
              <div key={perk.title} className={`${s.tile} ${s.tileSide}`}>
                <div className={s.tileArt} data-tone="plain">
                  {perk.art}
                </div>
                <h3 className={s.tileTitle}>{perk.title}</h3>
                <p className={s.tileNote}>{perk.note}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className={s.footer}>
        <span className={s.footerBrand}>
          <SunMark size={20} />
          June
        </span>
        <Link href="/dashboard">Dashboard</Link>
        <Link href="/privacy">Privacy</Link>
        <span className={s.footerNote}>Built for Burn The Chat with OpenUI and Monid</span>
      </footer>
    </div>
  );
}
