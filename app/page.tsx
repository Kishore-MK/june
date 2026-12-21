import Link from "next/link";
import { connection } from "next/server";
import { CardMock } from "@/site/CardMock";
import { CopyLine } from "@/site/CopyLine";
import { siteLinks } from "@/site/install";
import s from "@/site/landing.module.css";
import {
  ArrowRight,
  ChatIcon,
  CheckIcon,
  DashboardMock,
  LockIcon,
  NoPostIcon,
} from "@/site/Showcase";

const TRUST = [
  {
    icon: <NoPostIcon />,
    title: "June never posts for you.",
    note: "You pick the idea and you tap post. June has no way to post on its own.",
  },
  {
    icon: <LockIcon />,
    title: "Never asks for your passwords.",
    note: "Not for X, not for Instagram. June only reads public posts.",
  },
  {
    icon: <ChatIcon />,
    title: "Runs on the Claude you already pay for.",
    note: "No new app to learn. June is one more thing your Claude can do.",
  },
];

export default async function Home() {
  // The install link must point at whichever deployment serves this request.
  await connection();
  const links = siteLinks();

  return (
    <div className={s.page}>
      <header className={`${s.wrap} ${s.nav}`}>
        <Link href="/" className={s.brand}>
          June
        </Link>
        <nav className={s.navLinks} aria-label="Account">
          <Link href="/signin" className={s.navLink}>
            Sign in
          </Link>
          <Link href="/signup" className={`${s.btn} ${s.btnPrimary} ${s.btnSm}`}>
            <span className={s.wide}>Create your account</span>
            <span className={s.narrow}>Sign up</span>
          </Link>
        </nav>
      </header>

      <main>
        <section className={`${s.wrap} ${s.hero}`}>
          <h1 className={s.title}>
            <span>Claude, 100× better</span> <span className={s.titleSoft}>at making content.</span>
          </h1>
          <div className={s.heroFoot}>
            <p className={s.sub}>
              June plugs into the Claude you already use and connects it to your posts, live trends,
              top videos and an AI video studio. Claude plans, writes and makes your posts and
              Reels. You post the ones you like.
            </p>
            <div className={s.ctas}>
              <Link href="/signup" className={`${s.btn} ${s.btnPrimary} ${s.btnLg}`}>
                Create your account
              </Link>
              <a href="#how" className={`${s.btn} ${s.btnSecondary} ${s.btnLg}`}>
                See how it works
              </a>
            </div>
          </div>

          <div className={s.stage}>
            <CardMock />
          </div>
        </section>

        <section className={s.band} id="how" aria-labelledby="how-title">
          <div className={s.wrap}>
            <div className={s.bandHead}>
              <h2 id="how-title" className={s.h2}>
                How it works
              </h2>
              <p className={s.bandSub}>Three steps, about two minutes. You only do it once.</p>
            </div>

            <ol className={s.steps}>
              <li className={s.step}>
                <span className={s.stepNum} aria-hidden="true">
                  1
                </span>
                <h3 className={s.stepTitle}>Create your account</h3>
                <p className={s.stepNote}>
                  Your name, a username and a password. That&rsquo;s all.
                </p>
                <Link href="/signup" className={s.bandLink}>
                  Create your account <ArrowRight />
                </Link>
              </li>
              <li className={s.step}>
                <span className={s.stepNum} aria-hidden="true">
                  2
                </span>
                <h3 className={s.stepTitle}>Add June to Claude</h3>
                <p className={s.stepNote}>
                  Add June to Claude. Connect Monid and Higgsfield inside June: one sign-in each, no
                  keys.
                </p>
                <a
                  className={`${s.btn} ${s.btnOnBand}`}
                  href={links.installLink}
                  target="_blank"
                  rel="noopener"
                >
                  Add June to Claude
                </a>
                <p className={s.pasteLabel}>Or paste this link in Claude&rsquo;s connectors:</p>
                <CopyLine text={links.connectorUrl} />
              </li>
              <li className={s.step}>
                <span className={s.stepNum} aria-hidden="true">
                  3
                </span>
                <h3 className={s.stepTitle}>Ask June</h3>
                <p className={s.stepNote}>
                  &ldquo;June, what should I post today?&rdquo; Pick an idea, post it yourself. June
                  sees how it did and gets better each time.
                </p>
              </li>
            </ol>
          </div>
        </section>

        <section className={s.dash} aria-labelledby="dash-title">
          <div className={`${s.wrap} ${s.dashGrid}`}>
            <div className={s.dashText}>
              <h2 id="dash-title" className={s.h2}>
                See every idea and what it earned.
              </h2>
              <p className={s.lede}>
                Your dashboard keeps every idea June gave you, what you posted, and the likes and
                replies it got.
              </p>
              <ul className={s.points}>
                <li>
                  <CheckIcon /> Every idea, posted or skipped
                </li>
                <li>
                  <CheckIcon /> Real likes and replies from X and Instagram
                </li>
                <li>
                  <CheckIcon /> What June learned about your audience
                </li>
              </ul>
              <Link href="/dashboard" className={s.textLink}>
                Open your dashboard <ArrowRight />
              </Link>
            </div>
            <div className={s.dashArt}>
              <DashboardMock />
            </div>
          </div>
        </section>

        <section className={`${s.wrap} ${s.trust}`} aria-labelledby="trust-title">
          <h2 id="trust-title" className={s.h2}>
            You stay in charge.
          </h2>
          <ul className={s.trustRow}>
            {TRUST.map((t) => (
              <li key={t.title} className={s.trustItem}>
                {t.icon}
                <h3 className={s.trustTitle}>{t.title}</h3>
                <p className={s.trustNote}>{t.note}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className={s.wrap} aria-labelledby="start-title">
          <div className={s.final}>
            <h2 id="start-title" className={s.finalTitle}>
              Keep your Claude. Make it 100× better.
            </h2>
            <div className={s.ctas}>
              <Link href="/signup" className={`${s.btn} ${s.btnPrimary} ${s.btnLg}`}>
                Create your account
              </Link>
              <Link href="/signin" className={`${s.btn} ${s.btnSecondary} ${s.btnLg}`}>
                Sign in
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className={`${s.wrap} ${s.footer}`}>
        <p className={s.giant} aria-hidden="true">
          June
        </p>
        <div className={s.footRow}>
          <span className={s.footNote}>Built for Burn The Chat with OpenUI and Monid.</span>
          <nav className={s.footLinks} aria-label="Footer">
            <Link href="/dashboard">Dashboard</Link>
            <Link href="/signin">Sign in</Link>
            <Link href="/privacy">Privacy</Link>
            <a href="/llms.txt">llms.txt</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
