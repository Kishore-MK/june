/**
 * The signed-in dashboard (spec: plans/12-monochrome-design.md). Server component: everything comes
 * from `loadDashboard`; the view settings (`?status=`, `?range=`) are plain links, no client state.
 */
import Link from "next/link";
import { type ConnectProvider, connectPath } from "@/connect";
import s from "@/site/dashboard.module.css";
import { siteLinks } from "@/site/install";
import {
  cadenceLine,
  GOAL_LABEL,
  type OnboardingAnswers,
  PLATFORM_LABEL,
  TONE_LABEL,
} from "@/site/onboarding/schema";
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
  PlugIcon,
  PromptIcons,
  ReplyIcon,
  TrendIcon,
  XIcon,
} from "./icons";
import { hourLabel, type PlatformProfile } from "./profile";
import { ASK_JUNE, claudeAppLink, claudeChatLink, FIRST_PROMPT, TODAY_PROMPT } from "./prompts";

const PROVIDER_NAME: Record<ConnectProvider, string> = { monid: "Monid", higgsfield: "Higgsfield" };

/** Starts the sign-in for a provider and comes back to the dashboard. */
export function connectHref(provider: ConnectProvider, returnTo = "/dashboard"): string {
  return `${connectPath(provider)}?returnTo=${encodeURIComponent(returnTo)}`;
}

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
        {view.connected ? (
          <p className={s.flash} role="status">
            {PROVIDER_NAME[view.connected]} connected
          </p>
        ) : null}
        {view.connectError ? (
          <p className={s.flash} role="alert">
            Couldn’t connect {PROVIDER_NAME[view.connectError]}. Try again.
          </p>
        ) : null}

        <section className={s.hello}>
          <p className={s.helloDate}>{todayLabel()}</p>
          <h1 className={s.helloTitle}>Welcome back, {account.name}</h1>
          <p className={s.helloSub}>Every idea June gave you, what you posted, and how it did.</p>
        </section>

        {empty ? <EmptyHero connected={data.claude.connected} /> : <StatRow data={data} />}

        <ProfileCard data={data} />

        <div className={s.grid}>
          {empty ? null : (
            <div className={s.colMain}>
              <ChartCard daily={data.daily} view={view} />
              <IdeasCard data={data} view={view} />
            </div>
          )}
          <aside className={s.colSide} data-wide={empty ? "" : undefined}>
            {data.claude.connected ? <AskCard /> : <SetupCard data={data} />}
            <Connections data={data} username={account.username} />
            <VoiceCard data={data} />
            <Learned data={data} />
            {data.monid.runs > 0 ? <Credit data={data} /> : null}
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

/** Reel state on an idea: a plan, being made, ready to watch, or failed. */
function ReelMeta({ idea }: { idea: IdeaRow }) {
  if (idea.reel === "ready" && idea.videoUrl) {
    return (
      <a href={idea.videoUrl} target="_blank" rel="noopener noreferrer" className={s.textLink}>
        Watch Reel <ArrowUpRight size={14} />
      </a>
    );
  }
  const label =
    idea.reel === "making" ? "Making Reel…" : idea.reel === "failed" ? "Reel failed" : "Reel";
  return (
    <span className={s.metaItem} data-reel={idea.reel}>
      <InstagramIcon size={16} />
      {label}
    </span>
  );
}

function Idea({ idea }: { idea: IdeaRow }) {
  const r = idea.result;
  const platform =
    r?.platform ??
    (idea.status === "copied_ig" || idea.reel !== "none" || !idea.xText ? "instagram" : "x");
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
          {idea.reel !== "none" ? <ReelMeta idea={idea} /> : null}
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

// ---------- profile ----------

const SHORT_DAY: Record<string, string> = {
  Sunday: "Sun",
  Monday: "Mon",
  Tuesday: "Tue",
  Wednesday: "Wed",
  Thursday: "Thu",
  Friday: "Fri",
  Saturday: "Sat",
};

/** What June knows about you: numbers from your own posts, and your onboarding answers. */
function ProfileCard({ data }: { data: DashboardData }) {
  const { profile, creator } = data;
  const monid = Boolean(data.connections.monid);
  return (
    <section className={s.card} id="profile" aria-labelledby="profile-h">
      <div className={s.cardHeadRow}>
        <div>
          <h2 id="profile-h" className={s.cardTitle}>
            Your profile
          </h2>
          <p className={s.cardSub}>
            {profile
              ? `From your recent posts${data.profileUpdatedAt ? `, updated ${ago(data.profileUpdatedAt)}` : ""}. Times in UTC.`
              : "What June knows about how you post."}
          </p>
        </div>
        <Link href="/dashboard/settings" className={s.textLink}>
          Edit
        </Link>
      </div>
      {profile ? (
        <div className={s.pfPlatforms}>
          {profile.platforms.map((p) => (
            <PlatformStats key={p.platform} p={p} />
          ))}
        </div>
      ) : creator.startingFresh ? (
        <p className={s.pfEmpty}>
          <strong>June will learn as you post.</strong> Until then it uses your answers below.
        </p>
      ) : monid ? (
        <p className={s.pfEmpty}>
          <strong>Building your profile…</strong> It shows up here after your first chat with June
          in Claude.
        </p>
      ) : (
        <div className={s.pfEmpty}>
          <p>
            <strong>Connect Monid so June can learn how you post.</strong> One sign-in, no keys.
          </p>
          <a className={s.secondaryBtn} href={connectHref("monid")}>
            Connect Monid
          </a>
        </div>
      )}
      {creator.onboarding ? <Answers a={creator.onboarding} /> : null}
    </section>
  );
}

function PlatformStats({ p }: { p: PlatformProfile }) {
  const ig = p.platform === "instagram";
  const stats: { label: string; value: string; unit?: string }[] = [];
  if (p.postsPerWeek !== null) {
    stats.push({
      label: "Posts a week",
      value: String(Math.round(p.postsPerWeek * 10) / 10),
    });
  }
  if (ig && p.reelsShare !== null)
    stats.push({ label: "Reels", value: String(p.reelsShare), unit: "%" });
  if (p.bestDays[0]) {
    stats.push({ label: "Best day", value: SHORT_DAY[p.bestDays[0]] ?? p.bestDays[0] });
  }
  if (p.bestHours[0] !== undefined)
    stats.push({ label: "Best hour", value: hourLabel(p.bestHours[0]) });
  if (p.medianLength !== null && stats.length < 4) {
    stats.push({
      label: ig ? "Usual caption" : "Usual length",
      value: fmt(Math.round(p.medianLength)),
      unit: "chars",
    });
  }
  const top = p.topPosts[0];
  return (
    <div className={s.pfPlatform}>
      <p className={s.pfHead}>
        {ig ? <InstagramIcon size={16} /> : <XIcon size={16} />}
        {ig ? "Instagram" : "X"}
      </p>
      <dl className={s.pfStats}>
        {stats.slice(0, 4).map((st) => (
          <div key={st.label} className={s.pfStat}>
            <dt className={s.pfLabel}>{st.label}</dt>
            <dd className={s.pfValue}>
              {st.value}
              {st.unit ? <span className={s.pfUnit}>{st.unit}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
      {top ? (
        <p className={s.pfTop}>
          <span className={s.pfLabel}>Your best lately</span>
          <span className={s.pfTopText}>“{top.text}”</span>
          {top.url ? (
            <a href={top.url} target="_blank" rel="noopener noreferrer" className={s.textLink}>
              View <ArrowUpRight size={14} />
            </a>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

function Answers({ a }: { a: OnboardingAnswers }) {
  const all: [string, string][] = [
    ["Posts about", a.topics],
    ["For", a.audience],
    ["Goal", a.goal ? GOAL_LABEL[a.goal] : ""],
    [
      "Rhythm",
      a.cadence.x !== undefined || a.cadence.instagram !== undefined ? cadenceLine(a.cadence) : "",
    ],
    ["Sounds", a.tone.map((t) => TONE_LABEL[t]).join(", ")],
    ["Mostly on", a.mainPlatform ? PLATFORM_LABEL[a.mainPlatform] : ""],
  ];
  const rows = all.filter(([, v]) => v);
  if (rows.length === 0) return null;
  return (
    <dl className={s.answers} aria-label="Your answers">
      {rows.map(([k, v]) => (
        <div key={k} className={s.answer}>
          <dt className={s.pfLabel}>{k}</dt>
          <dd className={s.answerValue}>{v}</dd>
        </div>
      ))}
    </dl>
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

/** New or signed-out accounts: the four steps, with the ones already done ticked. */
function SetupCard({ data }: { data: DashboardData }) {
  const { installLink } = siteLinks();
  const monid = Boolean(data.connections.monid);
  const higgsfield = Boolean(data.connections.higgsfield);
  return (
    <section className={`${s.card} ${s.lead}`} aria-labelledby="setup-h">
      <h2 id="setup-h" className={s.cardTitle}>
        Set up June
      </h2>
      <p className={s.cardSub}>One sign-in each. No keys, no passwords to share.</p>
      <ol className={s.steps}>
        <Step n={1} done={monid}>
          <p>
            <strong>Connect Monid.</strong> June reads your public posts and trends through it.
          </p>
          {monid ? null : (
            <a className={s.secondaryBtn} href={connectHref("monid")}>
              Connect Monid
            </a>
          )}
        </Step>
        <Step n={2} done={higgsfield}>
          <p>
            <strong>Connect Higgsfield.</strong> Optional, for Reels. Needs a paid Higgsfield plan.
          </p>
          {higgsfield ? null : (
            <a className={s.secondaryBtn} href={connectHref("higgsfield")}>
              Connect Higgsfield
            </a>
          )}
        </Step>
        <Step n={3} done={data.claude.connected}>
          <p>
            <strong>Add June to Claude.</strong> Sign in with your June account.
          </p>
          <a className={s.secondaryBtn} href={installLink} target="_blank" rel="noopener">
            Add June <ArrowUpRight size={16} />
          </a>
        </Step>
        <Step n={4} done={false}>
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
        </Step>
      </ol>
    </section>
  );
}

function Step(props: { n: number; done: boolean; children: React.ReactNode }) {
  return (
    <li className={s.step} data-done={props.done ? "" : undefined}>
      <span className={s.stepNum}>
        {props.done ? <CheckIcon size={16} /> : props.n}
        <span className={s.srOnly}>{props.done ? " (done)" : ""}</span>
      </span>
      <div className={s.stepBody}>{props.children}</div>
    </li>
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
        <ProviderRow
          provider="monid"
          does="Reads your posts and trends"
          connection={data.connections.monid}
        />
        <ProviderRow
          provider="higgsfield"
          does="Makes your Reels with your Higgsfield credits. Needs a paid plan."
          connection={data.connections.higgsfield}
        />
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
          Handles and answers in Settings →
        </Link>
      </div>
      {claude.connected ? (
        <p className={s.cardNote}>Your history stays. June never posts for you.</p>
      ) : null}
    </section>
  );
}

/** Monid or Higgsfield: Connect (starts the sign-in) or the account + a small Disconnect. */
function ProviderRow(props: {
  provider: ConnectProvider;
  does: string;
  connection?: { accountLabel: string | null };
}) {
  const name = PROVIDER_NAME[props.provider];
  const c = props.connection;
  return (
    <li className={s.providerRow}>
      <span className={s.rowIcon}>
        <PlugIcon />
      </span>
      <span className={s.providerText}>
        <span className={s.rowName}>{name}</span>
        <span className={s.providerDoes}>
          {c ? `${c.accountLabel ? `${c.accountLabel} · ` : ""}Connected` : props.does}
        </span>
      </span>
      {c ? (
        <form method="post" action={`${connectPath(props.provider)}/disconnect`}>
          <button type="submit" className={s.smallBtn} aria-label={`Disconnect ${name}`}>
            Disconnect
          </button>
        </form>
      ) : (
        <a className={s.smallBtn} href={connectHref(props.provider)}>
          Connect<span className={s.srOnly}> {name}</span>
        </a>
      )}
    </li>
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
