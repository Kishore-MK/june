import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { IgLogo, XLogo } from "@/site/CardMock";
import { CopyPrompt } from "@/site/dashboard/CopyPrompt";
import {
  type DashboardData,
  type IdeaRow,
  type IdeaStatus,
  loadDashboard,
} from "@/site/dashboard/data";
import { ASK_JUNE, claudeAppLink, claudeChatLink, FIRST_PROMPT } from "@/site/dashboard/prompts";
import { readSession, SESSION_COOKIE } from "@/site/dashboard/session";
import s from "@/site/dashboard.module.css";
import { siteLinks } from "@/site/install";
import { SunMark } from "@/site/SunMark";

export const metadata: Metadata = {
  title: "Your dashboard",
  description: "Every idea June gave you, what you posted, and how it did.",
  robots: { index: false, follow: false },
};

const TODAY_PROMPT = ASK_JUNE[0]?.prompt ?? FIRST_PROMPT;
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
  return <Dashboard data={data} done={one("done")} />;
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

// ---------- Dashboard ----------

function Dashboard({ data, done }: { data: DashboardData; done?: string }) {
  const name = data.creator.xHandle ?? data.creator.igHandle;
  const { totals } = data;
  const share = (n: number) => (totals.ideas > 0 ? Math.round((n / totals.ideas) * 100) : 0);
  return (
    <div className={s.page}>
      <TopBar signedIn />
      <main className={s.main}>
        {done === "disconnected" ? (
          <p className={s.flash} role="status">
            Claude is signed out of June. Your history is still here. Reconnect any time.
          </p>
        ) : null}

        <section className={s.hello}>
          <p className={s.helloSmall}>Welcome back,</p>
          <h1 className={s.helloName}>
            {name ? `@${name}` : "creator"} <SunMark size={34} className={s.helloSun} />
          </h1>
          <p className={s.helloSub}>Every idea June gave you, what you posted, and how it did.</p>
        </section>

        {data.claude.connected ? (
          <AskJuneRow />
        ) : (
          <SetupSteps installLink={siteLinks().installLink} title="Reconnect June to Claude" />
        )}

        <ul className={s.stats} aria-label="Your numbers">
          <Stat tone="lilac" icon="💡" value={totals.ideas} label="ideas from June" />
          <Stat
            tone="mint"
            icon="✅"
            value={totals.posted}
            label="posted"
            bar={share(totals.posted)}
          />
          <Stat
            tone="peach"
            icon="📋"
            value={totals.copied_ig + totals.opened_x}
            label="opened to post"
            bar={share(totals.copied_ig + totals.opened_x)}
          />
          <Stat
            tone="sun"
            icon="👋"
            value={totals.skipped}
            label="skipped"
            bar={share(totals.skipped)}
          />
        </ul>

        <div className={s.grid}>
          <section className={s.panel} aria-labelledby="ideas-h">
            <div className={s.panelHead}>
              <h2 id="ideas-h" className={s.panelTitle}>
                Your ideas
              </h2>
              <span className={s.panelMeta}>
                {totals.ideas > data.ideas.length ? `Latest ${data.ideas.length}` : null}
              </span>
            </div>
            {data.ideas.length === 0 ? (
              <EmptyIdeas />
            ) : (
              <ol className={s.ideas}>
                {data.ideas.map((idea) => (
                  <Idea key={idea.id} idea={idea} />
                ))}
              </ol>
            )}
          </section>

          <aside className={s.side}>
            <Connected data={data} />
            <Voice data={data} />
            <Rules data={data} />
            <Usage data={data} />
          </aside>
        </div>
      </main>
    </div>
  );
}

function AskJuneRow() {
  return (
    <section className={s.ask} aria-labelledby="ask-h">
      <div className={s.askHead}>
        <h2 id="ask-h" className={s.panelTitle}>
          Ask June
        </h2>
        <span className={s.panelMeta}>Opens your Claude with this typed in. You press send.</span>
      </div>
      <ul className={s.askList}>
        {ASK_JUNE.map((a) => (
          <li key={a.id}>
            <a
              className={s.askBtn}
              data-tone={a.tone}
              href={claudeChatLink(a.prompt)}
              target="_blank"
              rel="noopener"
            >
              <span className={s.askEmoji} aria-hidden="true">
                {a.emoji}
              </span>
              <span className={s.askLabel}>{a.label}</span>
              <span className={s.askArrow} aria-hidden="true">
                ↗
              </span>
            </a>
          </li>
        ))}
      </ul>
      <p className={s.askNote}>
        Make sure June is on in Claude’s + menu. Use the Claude desktop app?{" "}
        <a href={claudeAppLink(TODAY_PROMPT)}>Open it there</a>.
      </p>
    </section>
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

function Stat(props: {
  tone: "lilac" | "mint" | "peach" | "sun";
  icon: string;
  value: number;
  label: string;
  bar?: number;
}) {
  return (
    <li className={s.stat} data-tone={props.tone}>
      <span className={s.statIcon} aria-hidden="true">
        {props.icon}
      </span>
      <span className={s.statValue}>{props.value}</span>
      <span className={s.statLabel}>{props.label}</span>
      {props.bar !== undefined ? (
        <span className={s.statBar} aria-hidden="true">
          <span className={s.statTrack}>
            <span className={s.statFill} style={{ width: `${props.bar}%` }} />
          </span>
          <span className={s.statPct}>{props.bar}%</span>
        </span>
      ) : (
        <span className={s.statHint}>made for you in Claude</span>
      )}
    </li>
  );
}

const STATUS_LABEL: Record<IdeaStatus, string> = {
  posted: "Posted",
  opened_x: "Opened in X",
  copied_ig: "Copied for Instagram",
  skipped: "Skipped",
  waiting: "Not used yet",
};

function Idea({ idea }: { idea: IdeaRow }) {
  const r = idea.result;
  return (
    <li className={s.idea}>
      <div className={s.ideaTop}>
        <span className={s.ideaWhen}>{ago(idea.createdAt)}</span>
        <span className={s.status} data-status={idea.status}>
          {STATUS_LABEL[idea.status]}
        </span>
      </div>
      <p className={s.ideaText}>
        {(r?.platform === "instagram" ? idea.igCaption : idea.xText).replace(/\n{2,}/g, "\n")}
      </p>
      <div className={s.ideaFoot}>
        <span className={s.trend}>
          <span aria-hidden="true">🔥</span> {idea.trend}
        </span>
        {r ? (
          <span className={s.result}>
            <span className={s.resultLogo}>{r.platform === "x" ? <XLogo /> : <IgLogo />}</span>
            <span>♥ {fmt(r.metrics.likes)}</span>
            <span>💬 {fmt(r.metrics.comments)}</span>
            {r.vsUsual !== null ? (
              <span className={s.lift} data-up={r.vsUsual >= 1 ? "" : undefined}>
                {r.vsUsual}× your usual
              </span>
            ) : null}
            {r.url ? (
              <a href={r.url} target="_blank" rel="noopener noreferrer" className={s.viewPost}>
                View post
              </a>
            ) : null}
          </span>
        ) : null}
      </div>
    </li>
  );
}

function EmptyIdeas() {
  return (
    <div className={s.empty}>
      <span className={s.emptyBubble}>what should I post today?</span>
      <p className={s.emptyText}>
        Nothing yet. Ask Claude this, and every idea June gives you shows up here, with what you
        posted and how it did.
      </p>
      <a className={s.pillBtn} href={claudeChatLink(TODAY_PROMPT)} target="_blank" rel="noopener">
        Ask June in Claude
      </a>
    </div>
  );
}

function Connected({ data }: { data: DashboardData }) {
  const links = siteLinks();
  const { claude, creator } = data;
  return (
    <section className={s.card} aria-labelledby="conn-h">
      <h2 id="conn-h" className={s.cardTitle}>
        Connected
      </h2>
      <ul className={s.rows}>
        <li className={s.row}>
          <span className={s.dot} data-on={claude.connected ? "" : undefined} aria-hidden="true" />
          <span className={s.rowMain}>Claude</span>
          <span className={s.rowSide}>
            {claude.connected ? (
              claude.lastSeen ? (
                `used ${ago(claude.lastSeen)}`
              ) : (
                "connected"
              )
            ) : (
              <a href={links.installLink} target="_blank" rel="noopener">
                Connect
              </a>
            )}
          </span>
        </li>
        <li className={s.row}>
          <span className={s.rowLogo}>
            <XLogo />
          </span>
          <span className={s.rowMain}>X</span>
          <span className={s.rowSide}>{creator.xHandle ? `@${creator.xHandle}` : "not set"}</span>
        </li>
        <li className={s.row}>
          <span className={s.rowLogo}>
            <IgLogo />
          </span>
          <span className={s.rowMain}>Instagram</span>
          <span className={s.rowSide}>{creator.igHandle ? `@${creator.igHandle}` : "not set"}</span>
        </li>
        <li className={s.row}>
          <span className={s.rowLogo} aria-hidden="true">
            🔑
          </span>
          <span className={s.rowMain}>Monid key</span>
          <span className={s.rowSide}>…{creator.keyHint}, encrypted</span>
        </li>
      </ul>
      {claude.connected ? (
        <form method="post" action="/dashboard/disconnect" className={s.disconnect}>
          <button type="submit" className={s.dangerBtn}>
            Sign Claude out of June
          </button>
          <span className={s.cardNote}>Your history stays. June never posts for you.</span>
        </form>
      ) : null}
    </section>
  );
}

function Voice({ data }: { data: DashboardData }) {
  const v = data.voice;
  return (
    <section className={s.card} aria-labelledby="voice-h">
      <h2 id="voice-h" className={s.cardTitle}>
        Your voice
      </h2>
      {v ? (
        <>
          <p className={s.cardText}>{v.summary}</p>
          <div className={s.chips}>
            {[...v.tone, ...v.keywords].slice(0, 8).map((t) => (
              <span key={t} className={s.chip}>
                {t}
              </span>
            ))}
          </div>
          <p className={s.cardNote}>To change it, tell Claude: “June, I sound more like …”</p>
        </>
      ) : (
        <p className={s.cardText}>June learns your voice the first time you ask for ideas.</p>
      )}
    </section>
  );
}

function Rules({ data }: { data: DashboardData }) {
  const { active, proposed } = data.rules;
  return (
    <section className={s.card} aria-labelledby="rules-h">
      <h2 id="rules-h" className={s.cardTitle}>
        What June learned
      </h2>
      {active.length === 0 && proposed.length === 0 ? (
        <p className={s.cardText}>
          After a few posts, June spots what works for you and asks before it changes anything.
        </p>
      ) : (
        <ul className={s.rules}>
          {active.map((r) => (
            <li key={r} className={s.rule}>
              <span aria-hidden="true">✓</span> {r}
            </li>
          ))}
          {proposed.map((r) => (
            <li key={r} className={s.rule} data-proposed="">
              <span aria-hidden="true">?</span> {r}
              <span className={s.ruleNote}>waiting for your yes in Claude</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Usage({ data }: { data: DashboardData }) {
  const { monid } = data;
  return (
    <section className={s.card} aria-labelledby="usage-h">
      <h2 id="usage-h" className={s.cardTitle}>
        Monid credit used
      </h2>
      <p className={s.usage}>
        <span className={s.usageBig}>${monid.spentUsd.toFixed(monid.spentUsd < 1 ? 4 : 2)}</span>
        <span className={s.cardNote}>
          {monid.runs} {monid.runs === 1 ? "lookup" : "lookups"}
          {monid.lastRun ? `, last ${ago(monid.lastRun)}` : ""}
        </span>
      </p>
      <p className={s.cardNote}>
        Paid from your own Monid credit, for public posts and trends only. {data.postsTracked} of
        your posts tracked.
      </p>
    </section>
  );
}

// ---------- helpers ----------

function fmt(n: number): string {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", or a short date. */
function ago(date: Date, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - date.getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const days = Math.floor(s / 86400);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return date.toLocaleDateString("en", { month: "short", day: "numeric" });
}
