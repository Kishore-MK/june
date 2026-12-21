import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { CopyPrompt } from "@/site/dashboard/CopyPrompt";
import { DashboardView } from "@/site/dashboard/DashboardView";
import { loadDashboard } from "@/site/dashboard/data";
import { claudeChatLink, FIRST_PROMPT, TODAY_PROMPT } from "@/site/dashboard/prompts";
import { readSession, SESSION_COOKIE } from "@/site/dashboard/session";
import s from "@/site/dashboard.module.css";
import { siteLinks } from "@/site/install";
import { SunMark } from "@/site/SunMark";

export const metadata: Metadata = {
  title: "Your dashboard",
  description: "Every idea June gave you, what you posted, and how it did.",
  robots: { index: false, follow: false },
};

const MONID_KEYS = "https://monid.ai";

const ERRORS: Record<string, string> = {
  key: "That doesn’t look like a Monid key. Paste the whole key.",
  unknown: "June doesn’t know this key yet. Add June to Claude first, then come back.",
  slow: "Too many tries. Wait a minute and try again.",
  expired: "That form expired. Try again.",
  revoked: "Monid says this key no longer works. Made a new one? Reconnect June in Claude with it.",
  monid: "We couldn’t reach Monid just now. Try again in a moment.",
};

/** Only our own codes: `?error=__proto__` must not reach the page as an object. */
function errorText(code: string | undefined): string | undefined {
  return code && Object.hasOwn(ERRORS, code) ? ERRORS[code] : undefined;
}

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function DashboardPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const one = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : undefined);
  const creatorId = readSession((await cookies()).get(SESSION_COOKIE)?.value);
  const data = creatorId ? await loadDashboard(creatorId) : null;
  if (!data) return <SignIn error={errorText(one("error"))} />;
  const handle = data.creator.xHandle ?? data.creator.igHandle ?? "creator";
  // Stand-in until accounts land: the creator's handle as name and username.
  return (
    <DashboardView data={data} account={{ name: handle, username: `@${handle}` }} query={params} />
  );
}

// ---------- Sign in ----------

function SignIn({ error }: { error?: string }) {
  const links = siteLinks();
  return (
    <div className={s.page}>
      <TopBar />
      <main className={s.signIn}>
        <div className={s.signCard}>
          <span className={s.signSun} aria-hidden="true">
            <SunMark size={44} />
          </span>
          <h1 className={s.signTitle}>Your June dashboard</h1>
          <p className={s.signSub}>
            Paste the Monid key you connected June with. That’s how June knows it’s you.
          </p>
          <form className={s.signForm} method="post" action="/dashboard/sign-in">
            <label className={s.srOnly} htmlFor="monid_key">
              Your Monid key
            </label>
            <input
              id="monid_key"
              name="monid_key"
              type="password"
              required
              minLength={8}
              maxLength={256}
              autoComplete="off"
              spellCheck={false}
              placeholder="Your Monid key"
              className={s.signInput}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "sign-error" : undefined}
            />
            {error ? (
              <p id="sign-error" className={s.signError} role="alert">
                {error}
              </p>
            ) : null}
            <button type="submit" className={s.pillBtn}>
              Open my dashboard
            </button>
          </form>
          <p className={s.signNote}>
            Lost your key?{" "}
            <a href={MONID_KEYS} target="_blank" rel="noopener">
              Find it on Monid
            </a>
            .
          </p>
        </div>
        <SetupSteps installLink={links.installLink} title="New to June? Three steps." signIn />
      </main>
    </div>
  );
}

function TopBar({ signedIn = false }: { signedIn?: boolean }) {
  return (
    <header className={s.top}>
      <Link href="/" className={s.brand}>
        <SunMark size={30} />
        June
      </Link>
      {signedIn ? (
        <div className={s.topActions}>
          <a
            className={s.ghostBtn}
            href={claudeChatLink(TODAY_PROMPT)}
            target="_blank"
            rel="noopener"
          >
            Ask June in Claude
          </a>
          <form method="post" action="/dashboard/sign-out">
            <button type="submit" className={s.textBtn}>
              Sign out
            </button>
          </form>
        </div>
      ) : null}
    </header>
  );
}

function SetupSteps({
  installLink,
  title,
  signIn = false,
}: {
  installLink: string;
  title: string;
  signIn?: boolean;
}) {
  return (
    <section className={s.setup} aria-label={title}>
      <h2 className={s.panelTitle}>{title}</h2>
      <ol className={s.steps}>
        <li className={s.step}>
          <span className={s.stepNum}>1</span>
          <span className={s.stepBody}>
            <strong>Add June to Claude.</strong> Paste your Monid key once.
          </span>
          <a className={s.stepBtn} href={installLink} target="_blank" rel="noopener">
            Add June
          </a>
        </li>
        <li className={s.step}>
          <span className={s.stepNum}>2</span>
          <span className={s.stepBody}>
            <strong>Say hi to June.</strong> “{FIRST_PROMPT}”
          </span>
          <span className={s.stepActions}>
            <a
              className={s.stepBtn}
              href={claudeChatLink(FIRST_PROMPT)}
              target="_blank"
              rel="noopener"
            >
              Open Claude
            </a>
            <CopyPrompt text={FIRST_PROMPT} className={s.copyBtn} />
          </span>
        </li>
        <li className={s.step}>
          <span className={s.stepNum}>3</span>
          <span className={s.stepBody}>
            <strong>{signIn ? "Come back and sign in." : "Come back here."}</strong> Everything June
            makes with you shows up on this page.
          </span>
        </li>
      </ol>
    </section>
  );
}
