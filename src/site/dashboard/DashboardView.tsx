/**
 * The signed-in dashboard (spec: plans/12-monochrome-design.md). Server component: everything comes
 * from `loadDashboard`; the view settings (`?status=`, `?range=`) are plain links, no client state.
 */
import Link from "next/link";
import s from "@/site/dashboard.module.css";
import { siteLinks } from "@/site/install";
import { CopyPrompt } from "./CopyPrompt";
import type { DashboardData, DayCount, IdeaRow, IdeaStatus } from "./data";
import {
  ago,
  dashboardHref,
  dayLabel,
  filterOf,
  fmt,
  lastDays,
  parseView,
  percent,
  type Query,
  type StatusFilter,
  usd,
  type View,
} from "./format";
import {
  ArrowUpRight,
  AskIcon,
  CheckIcon,
  HeartIcon,
  InstagramIcon,
  KeyIcon,
  PlugIcon,
  PromptIcons,
  ReplyIcon,
  TrendIcon,
  XIcon,
} from "./icons";
import { ASK_JUNE, claudeAppLink, claudeChatLink, FIRST_PROMPT, TODAY_PROMPT } from "./prompts";

export interface Account {
  name: string;
  username: string;
}

export function DashboardView({
  data,
  account,
  query,
}: {
  data: DashboardData;
  account: Account;
  /** The page's search params, for `?status=`, `?range=` and `?done=`. */
  query?: Query;
}) {
  const view = parseView(query);
  const empty = data.totals.ideas === 0;
  return (
    <div className={s.page}>
      <TopBar />
      <main className={s.main}>
        {view.done === "disconnected" ? (
          <p className={s.flash} role="status">
            Claude is signed out of June. Your history is still here. Reconnect any time.
          </p>
        ) : null}

        <section className={s.hello}>
          <p className={s.helloDate}>{todayLabel()}</p>
          <h1 className={s.helloTitle}>Welcome back, {account.name}</h1>
          <p className={s.helloSub}>Every idea June gave you, what you posted, and how it did.</p>
        </section>

        {empty ? <EmptyHero connected={data.claude.connected} /> : <StatRow data={data} />}

        <div className={s.grid}>
          {empty ? null : (
            <div className={s.colMain}>
              <ChartCard daily={data.daily} view={view} />
              <IdeasCard data={data} view={view} />
            </div>
          )}
          <aside className={s.colSide} data-wide={empty ? "" : undefined}>
            {data.claude.connected ? <AskCard /> : empty ? null : <SetupCard />}
            <Connections data={data} username={account.username} />
            <VoiceCard data={data} />
            <Learned data={data} />
            <Credit data={data} />
          </aside>
        </div>
      </main>
    </div>
  );
}

// ---------- top ----------

function TopBar() {
  return (
    <header className={s.top}>
      <Link href="/" className={s.brand}>
        June
      </Link>
      <nav className={s.topNav} aria-label="Account">
        <Link href="/dashboard/settings" className={s.topLink}>
          Settings
        </Link>
        <form method="post" action="/auth/sign-out" className={s.topForm}>
          <button type="submit" className={s.topLink}>
            Sign out
          </button>
        </form>
        <a
          className={s.primaryBtn}
          href={claudeChatLink(TODAY_PROMPT)}
          target="_blank"
          rel="noopener"
        >
          <span className={s.topAskLong}>Ask June in Claude</span>
          <span className={s.topAskShort}>Ask June</span>
          <ArrowUpRight size={18} />
        </a>
      </nav>
    </header>
  );
}

function todayLabel(now = new Date()): string {
  return now.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
}

// ---------- numbers ----------

function StatRow({ data }: { data: DashboardData }) {
  const { totals, daily } = data;
  const week = lastDays(daily, 7);
  const two = lastDays(daily, 14);
  const opened = totals.opened_x + totals.copied_ig;
  return (
    <section className={s.stats} aria-label="Your numbers">
      <div className={s.hero}>
        <div className={s.heroTop}>
          <p className={s.heroLabel}>Ideas you posted</p>
          <p className={s.heroDelta}>
            {week.posted > 0 ? `+${week.posted} this week` : "None this week yet"}
          </p>
        </div>
        <p className={s.heroValue}>{fmt(totals.posted)}</p>
        <p className={s.heroSub}>
          {percent(totals.posted, totals.ideas)}% of {fmt(totals.ideas)} ideas from June
        </p>
        <MiniBars series={two.series} />
      </div>
      <Stat
        label="Ideas from June"
        value={totals.ideas}
        week={week.series}
        foot={week.ideas > 0 ? `+${week.ideas} in the last 7 days` : "None in the last 7 days"}
      />
      <Stat
        label="Opened to post"
        value={opened}
        share={percent(opened, totals.ideas)}
        foot="of ideas"
      />
      <Stat
        label="Skipped"
        value={totals.skipped}
        share={percent(totals.skipped, totals.ideas)}
        foot="of ideas"
      />
    </section>
  );
}

function Stat(props: {
  label: string;
  value: number;
  foot: string;
  share?: number;
  week?: DayCount[];
}) {
  const weekMax = Math.max(1, ...(props.week ?? []).map((d) => d.ideas));
  return (
    <div className={s.stat}>
      <p className={s.statLabel}>{props.label}</p>
      <p className={s.statValue}>{fmt(props.value)}</p>
      {props.week ? (
        <div className={s.statFoot}>
          <span className={s.spark} aria-hidden="true">
            {props.week.map((d) => (
              <span
                key={d.date}
                className={s.sparkCol}
                title={`${dayLabel(d.date)}: ${d.ideas} ideas`}
              >
                <span className={s.sparkFill} style={{ height: `${(d.ideas / weekMax) * 100}%` }} />
              </span>
            ))}
          </span>
          <span>{props.foot}</span>
        </div>
      ) : props.share !== undefined ? (
        <div className={s.statFoot}>
          <span className={s.meter} aria-hidden="true">
            <span style={{ width: `${props.share}%` }} />
          </span>
          <span>
            <strong>{props.share}%</strong> {props.foot}
          </span>
        </div>
      ) : (
        <p className={s.statFoot}>{props.foot}</p>
      )}
    </div>
  );
}

/** The hero's bars: ideas posted over the last 14 days as a running total, white on the inverted card. */
function MiniBars({ series }: { series: DayCount[] }) {
  let run = 0;
  const running = series.map((d) => {
    run += d.posted;
    return { date: d.date, total: run };
  });
  const top = Math.max(1, run);
  return (
    <div className={s.miniWrap}>
      <div
        className={s.mini}
        role="img"
        aria-label={`${run} ideas posted in the last ${series.length} days`}
      >
        {running.map((d) => (
          <span key={d.date} className={s.miniCol} title={`${dayLabel(d.date)}: ${d.total} so far`}>
            <span style={{ height: `${(d.total / top) * 100}%` }} />
          </span>
        ))}
      </div>
      <p className={s.miniAxis} aria-hidden="true">
        <span>{series.length} days ago</span>
        <span>Today</span>
      </p>
    </div>
  );
}

function ChartCard({ daily, view }: { daily: DayCount[]; view: View }) {
  const { series, ideas, posted, max } = lastDays(daily, view.range);
  const top = Math.max(1, max);
  const step = view.range === 14 ? 1 : 5;
  return (
    <section className={s.card} aria-labelledby="chart-h">
      <div className={s.cardHead}>
        <div>
          <h2 id="chart-h" className={s.cardTitle}>
            Ideas per day
          </h2>
          <p className={s.chartSum}>
            <span className={s.chartBig}>{ideas}</span> ideas
            <span className={s.chartDot} aria-hidden="true" />
            <span className={s.chartBig}>{posted}</span> posted
          </p>
        </div>
        <Segmented
          label="Chart range"
          items={[
            { key: "14", text: "14 days", href: dashboardHref(view, { range: 14 }) },
            { key: "30", text: "30 days", href: dashboardHref(view, { range: 30 }) },
          ]}
          active={String(view.range)}
        />
      </div>
      <div
        className={s.chart}
        data-range={view.range}
        role="img"
        aria-label={`${ideas} ideas and ${posted} posted in the last ${view.range} days`}
      >
        <div className={s.chartGrid} aria-hidden="true">
          <span>{top}</span>
          <span>{Math.round(top / 2) === top ? "" : Math.round(top / 2)}</span>
          <span>0</span>
        </div>
        <div className={s.chartBars}>
          {series.map((d, i) => {
            const isToday = i === series.length - 1;
            const label = isToday ? "Today" : i % step === 0 ? String(Number(d.date.slice(8))) : "";
            return (
              <div
                key={d.date}
                className={s.barCol}
                title={`${dayLabel(d.date)}: ${d.ideas} ideas, ${d.posted} posted`}
              >
                <span className={s.barTrack}>
                  <span className={s.barIdeas} style={{ height: `${(d.ideas / top) * 100}%` }}>
                    <span
                      className={s.barPosted}
                      style={{ height: d.ideas > 0 ? `${(d.posted / d.ideas) * 100}%` : 0 }}
                    />
                  </span>
                </span>
                <span
                  className={s.barLabel}
                  data-today={isToday ? "" : undefined}
                  data-minor={step === 1 && (series.length - 1 - i) % 2 === 1 ? "" : undefined}
                >
                  {label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <p className={s.chartKey}>
        <span className={s.keyPosted} aria-hidden="true" /> Posted
        <span className={s.keyIdea} aria-hidden="true" /> Not posted
      </p>
    </section>
  );
}

function Segmented(props: {
  label: string;
  items: { key: string; text: string; href: string; count?: number }[];
  active: string;
}) {
  return (
    <nav className={s.seg} aria-label={props.label}>
      {props.items.map((it) => (
        <Link
          key={it.key}
          href={it.href}
          scroll={false}
          className={s.segItem}
          aria-current={it.key === props.active ? "true" : undefined}
        >
          {it.text}
          {it.count !== undefined ? <span className={s.segCount}>{it.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

// ---------- ideas ----------

const STATUS_LABEL: Record<IdeaStatus, string> = {
  posted: "Posted",
  opened_x: "Opened in X",
  copied_ig: "Copied for Instagram",
  skipped: "Skipped",
  waiting: "Not used yet",
};

const FILTER_LABEL: Record<StatusFilter, string> = {
  all: "All",
  waiting: "Waiting",
  opened: "Opened",
  posted: "Posted",
  skipped: "Skipped",
};

function IdeasCard({ data, view }: { data: DashboardData; view: View }) {
  const { totals } = data;
  const counts: Record<StatusFilter, number> = {
    all: totals.ideas,
    waiting: totals.waiting,
    opened: totals.opened_x + totals.copied_ig,
    posted: totals.posted,
    skipped: totals.skipped,
  };
  const shown =
    view.status === "all"
      ? data.ideas
      : data.ideas.filter((i) => filterOf(i.status) === view.status);
  const partial = totals.ideas > data.ideas.length;
  return (
    <section className={s.card} id="ideas" aria-labelledby="ideas-h">
      <div className={s.cardHead}>
        <div>
          <h2 id="ideas-h" className={s.cardTitle}>
            Your ideas
          </h2>
          <p className={s.cardSub}>
            {partial ? `Your latest ${data.ideas.length} of ${totals.ideas}` : "Newest first"}
          </p>
        </div>
      </div>
      <Segmented
        label="Filter ideas"
        items={(Object.keys(FILTER_LABEL) as StatusFilter[]).map((k) => ({
          key: k,
          text: FILTER_LABEL[k],
          count: counts[k],
          href: `${dashboardHref(view, { status: k })}#ideas`,
        }))}
        active={view.status}
      />
      {shown.length === 0 ? (
        <p className={s.listEmpty}>
          No {FILTER_LABEL[view.status].toLowerCase()} ideas
          {partial ? ` in your latest ${data.ideas.length}` : ""}.
        </p>
      ) : (
        <ol className={s.ideas}>
          {shown.map((idea) => (
            <Idea key={idea.id} idea={idea} />
          ))}
        </ol>
      )}
    </section>
  );
}

function Idea({ idea }: { idea: IdeaRow }) {
  const r = idea.result;
  const platform = r?.platform ?? (idea.status === "copied_ig" ? "instagram" : "x");
  const text = (platform === "instagram" ? idea.igCaption : idea.xText).replace(/\n{2,}/g, "\n");
  return (
    <li className={s.idea} data-status={idea.status}>
      <div className={s.ideaStatus}>
        <span className={s.dot} data-status={idea.status} aria-hidden="true" />
        <span>{STATUS_LABEL[idea.status]}</span>
      </div>
      <div className={s.ideaBody}>
        <p className={s.ideaText}>{text}</p>
        <p className={s.ideaMeta}>
          <span className={s.metaItem}>
            {platform === "x" ? <XIcon size={16} /> : <InstagramIcon size={16} />}
            {platform === "x" ? "X" : "Instagram"}
          </span>
          <span className={s.metaItem}>
            <TrendIcon size={16} />
            <span className={s.trend}>{idea.trend}</span>
          </span>
          <span className={s.metaItem}>{ago(idea.createdAt)}</span>
        </p>
      </div>
      {r ? (
        <div className={s.ideaResult}>
          <span className={s.metrics}>
            <span className={s.metric} title="Likes">
              <HeartIcon size={16} />
              {fmt(r.metrics.likes)}
            </span>
            <span className={s.metric} title="Replies">
              <ReplyIcon size={16} />
              {fmt(r.metrics.comments)}
            </span>
          </span>
          {r.vsUsual !== null ? (
            <span className={s.lift} data-up={r.vsUsual >= 1 ? "" : undefined}>
              {r.vsUsual}× your usual
            </span>
          ) : null}
          {r.url ? (
            <a href={r.url} target="_blank" rel="noopener noreferrer" className={s.textLink}>
              View post <ArrowUpRight size={14} />
            </a>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

// ---------- empty account ----------

function EmptyHero({ connected }: { connected: boolean }) {
  const prompt = connected ? TODAY_PROMPT : FIRST_PROMPT;
  return (
    <section className={s.emptyHero} aria-labelledby="empty-h">
      <div className={s.emptyCopy}>
        <h2 id="empty-h" className={s.emptyTitle}>
          Your first idea is one message away.
        </h2>
        <p className={s.emptySub}>
          {connected
            ? "Ask June in Claude. Every idea it gives you lands here, with what you posted and how it did."
            : "Add June to Claude, say hi, and every idea it gives you lands here."}
        </p>
        <div className={s.emptyActions}>
          {connected ? (
            <a
              className={s.primaryBtn}
              href={claudeChatLink(prompt)}
              target="_blank"
              rel="noopener"
            >
              Ask June in Claude <ArrowUpRight size={18} />
            </a>
          ) : (
            <a
              className={s.primaryBtn}
              href={siteLinks().installLink}
              target="_blank"
              rel="noopener"
            >
              Add June to Claude <ArrowUpRight size={18} />
            </a>
          )}
          <CopyPrompt text={prompt} className={s.secondaryBtn} label="Copy the message" />
        </div>
        {connected ? null : (
          <p className={s.emptyQuote}>
            Already added June?{" "}
            <a
              className={s.textLink}
              href={claudeChatLink(FIRST_PROMPT)}
              target="_blank"
              rel="noopener"
            >
              Say hi in Claude <ArrowUpRight size={14} />
            </a>
          </p>
        )}
        <p className={s.emptyQuote}>“{prompt}”</p>
      </div>
      <div className={s.emptyArt} aria-hidden="true">
        {[38, 62, 30, 80, 52, 70, 44, 90, 58, 36, 74, 48, 66, 100].map((h, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed decorative bars
          <span key={i} style={{ height: `${h}%` }} />
        ))}
      </div>
    </section>
  );
}

// ---------- side column ----------

function AskCard() {
  return (
    <section className={`${s.card} ${s.lead}`} aria-labelledby="ask-h">
      <h2 id="ask-h" className={s.cardTitle}>
        Ask June in Claude
      </h2>
      <p className={s.cardSub}>Opens a new chat with this typed in. You press send.</p>
      <ul className={s.askList}>
        {ASK_JUNE.map((a) => {
          const PromptIcon = PromptIcons[a.id];
          return (
            <li key={a.id} className={s.ask}>
              <a
                className={s.askLink}
                href={claudeChatLink(a.prompt)}
                target="_blank"
                rel="noopener"
              >
                <span className={s.askIcon}>
                  <PromptIcon />
                </span>
                <span className={s.askText}>
                  <span className={s.askLabel}>{a.label}</span>
                  <span className={s.askHint}>{a.hint}</span>
                </span>
                <span className={s.askArrow}>
                  <ArrowUpRight size={18} />
                </span>
              </a>
              <CopyPrompt text={a.prompt} className={s.iconBtn} compact />
            </li>
          );
        })}
      </ul>
      <p className={s.cardNote}>
        Turn June on in Claude’s + menu first. Using the Claude desktop app?{" "}
        <a href={claudeAppLink(TODAY_PROMPT)} className={s.textLink}>
          Open it there
        </a>
      </p>
    </section>
  );
}

function SetupCard() {
  const { installLink } = siteLinks();
  return (
    <section className={`${s.card} ${s.lead}`} aria-labelledby="setup-h">
      <h2 id="setup-h" className={s.cardTitle}>
        Reconnect June to Claude
      </h2>
      <p className={s.cardSub}>Claude is not signed in to June right now.</p>
      <ol className={s.steps}>
        <li className={s.step}>
          <span className={s.stepNum}>1</span>
          <div className={s.stepBody}>
            <p>
              <strong>Add June to Claude.</strong> Sign in with your June account.
            </p>
            <a className={s.secondaryBtn} href={installLink} target="_blank" rel="noopener">
              Add June <ArrowUpRight size={16} />
            </a>
          </div>
        </li>
        <li className={s.step}>
          <span className={s.stepNum}>2</span>
          <div className={s.stepBody}>
            <p>
              <strong>Say hi to June.</strong> “{FIRST_PROMPT}”
            </p>
            <div className={s.stepActions}>
              <a
                className={s.secondaryBtn}
                href={claudeChatLink(FIRST_PROMPT)}
                target="_blank"
                rel="noopener"
              >
                Open Claude <ArrowUpRight size={16} />
              </a>
              <CopyPrompt text={FIRST_PROMPT} className={s.secondaryBtn} />
            </div>
          </div>
        </li>
        <li className={s.step}>
          <span className={s.stepNum}>3</span>
          <div className={s.stepBody}>
            <p>
              <strong>Come back here.</strong> Everything June makes with you shows up on this page.
            </p>
          </div>
        </li>
      </ol>
    </section>
  );
}

function Connections({ data, username }: { data: DashboardData; username: string }) {
  const { claude, creator } = data;
  return (
    <section className={s.card} aria-labelledby="conn-h">
      <div className={s.cardHeadRow}>
        <h2 id="conn-h" className={s.cardTitle}>
          Connections
        </h2>
        <span className={s.cardMeta}>@{username}</span>
      </div>
      <ul className={s.rows}>
        <Row icon={<PlugIcon />} name="Claude">
          {claude.connected ? (
            claude.lastSeen ? (
              `Used ${ago(claude.lastSeen)}`
            ) : (
              "Connected"
            )
          ) : (
            <a href={siteLinks().installLink} target="_blank" rel="noopener" className={s.textLink}>
              Connect
            </a>
          )}
        </Row>
        <Row icon={<XIcon />} name="X">
          {creator.xHandle ? `@${creator.xHandle}` : "Not set"}
        </Row>
        <Row icon={<InstagramIcon />} name="Instagram">
          {creator.igHandle ? `@${creator.igHandle}` : "Not set"}
        </Row>
        <Row icon={<KeyIcon />} name="Monid key">
          …{creator.keyHint}
        </Row>
      </ul>
      <div className={s.connFoot}>
        {claude.connected ? (
          <form method="post" action="/dashboard/disconnect">
            <button type="submit" className={s.secondaryBtn}>
              Sign Claude out of June
            </button>
          </form>
        ) : null}
        <Link href="/dashboard/settings" className={s.textLink}>
          Key and handles in Settings →
        </Link>
      </div>
      {claude.connected ? (
        <p className={s.cardNote}>Your history stays. June never posts for you.</p>
      ) : null}
    </section>
  );
}

function Row(props: { icon: React.ReactNode; name: string; children: React.ReactNode }) {
  return (
    <li className={s.row}>
      <span className={s.rowIcon}>{props.icon}</span>
      <span className={s.rowName}>{props.name}</span>
      <span className={s.rowSide}>{props.children}</span>
    </li>
  );
}

function VoiceCard({ data }: { data: DashboardData }) {
  const v = data.voice;
  return (
    <section className={s.card} aria-labelledby="voice-h">
      <h2 id="voice-h" className={s.cardTitle}>
        Your voice
      </h2>
      {v ? (
        <>
          <p className={s.cardText}>{v.summary}</p>
          <ul className={s.chips} aria-label="Tone and words">
            {[...new Set([...v.tone, ...v.keywords])].slice(0, 8).map((t) => (
              <li key={t} className={s.chip}>
                {t}
              </li>
            ))}
          </ul>
          <p className={s.cardNote}>To change it, tell Claude: “June, I sound more like …”</p>
        </>
      ) : (
        <p className={s.cardText}>June learns your voice the first time you ask for ideas.</p>
      )}
    </section>
  );
}

function Learned({ data }: { data: DashboardData }) {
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
              <span className={s.ruleIcon}>
                <CheckIcon size={18} />
              </span>
              <span>{r}</span>
            </li>
          ))}
          {proposed.map((r) => (
            <li key={r} className={s.rule} data-proposed="">
              <span className={s.ruleIcon}>
                <AskIcon size={18} />
              </span>
              <span>
                {r}
                <span className={s.ruleNote}>Waiting for your yes in Claude</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Credit({ data }: { data: DashboardData }) {
  const { monid } = data;
  return (
    <section className={s.card} aria-labelledby="credit-h">
      <h2 id="credit-h" className={s.cardTitle}>
        Monid credit used
      </h2>
      <p className={s.creditValue}>{usd(monid.spentUsd)}</p>
      <p className={s.cardSub}>
        {monid.runs} {monid.runs === 1 ? "lookup" : "lookups"}
        {monid.lastRun ? `, last ${ago(monid.lastRun)}` : ""} · {data.postsTracked} of your posts
        tracked
      </p>
      <p className={s.cardNote}>
        Paid from your own Monid credit, for public posts and trends only.
      </p>
    </section>
  );
}
