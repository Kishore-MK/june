import Link from "next/link";
import { MONID_SIGNUP_URL } from "@/auth/page";
import { SETUP_MESSAGES, type SetupError, setupField } from "@/auth/setup";
import {
  FIELD,
  GOAL_LABEL,
  GOALS,
  IG_CADENCE,
  MAIN_PLATFORMS,
  ONBOARDING_MESSAGES,
  type OnboardingError,
  PLATFORM_LABEL,
  TONE_LABEL,
  TONES,
  X_CADENCE,
} from "@/site/onboarding/schema";
import type { SetupValues } from "@/site/onboarding/values";
import { Alert, AuthShell, SignOutButton } from "./AuthShell";
import s from "./auth.module.css";

const EXTRA_ERRORS: Record<string, string> = {
  slow: "Too many tries. Wait a few minutes, then try again.",
  expired: "That form expired. Try again.",
};

/** Which part of the form an error belongs to. Legacy key errors live in the "older account" box. */
function setupError(code: string | undefined): { field: string; text: string } | undefined {
  if (!code) return undefined;
  if (Object.hasOwn(SETUP_MESSAGES, code)) {
    const c = code as SetupError;
    const field = setupField(c);
    return { field: field === "key" || c === "monid" ? "legacy" : field, text: SETUP_MESSAGES[c] };
  }
  if (Object.hasOwn(ONBOARDING_MESSAGES, code)) {
    return { field: code, text: ONBOARDING_MESSAGES[code as OnboardingError] };
  }
  if (Object.hasOwn(EXTRA_ERRORS, code)) return { field: "form", text: EXTRA_ERRORS[code] ?? "" };
  return undefined;
}

const DONE: Record<string, string> = {
  saved: "Saved.",
  moved: "Done. Your older June history is on this account now.",
};

/**
 * Handles + onboarding questions, one screen, mostly taps. `mode="setup"` is Finish setup (new
 * accounts, no Monid key); `mode="settings"` edits the same answers later and keeps a small box
 * for moving an older (Monid key) June account onto this login.
 */
export function FinishSetup(props: {
  mode: "setup" | "settings";
  name: string;
  error?: string;
  done?: string;
  values?: SetupValues;
  /** Settings only: the account already carries an old Monid key (last 4 shown). */
  keyHint?: string | null;
}) {
  const settings = props.mode === "settings";
  const v = props.values ?? {};
  const err = setupError(props.error);
  const on = (field: string) => (err?.field === field ? err.text : undefined);
  const xErr = on("x");
  const igErr = on("ig");
  const handlesErr = on("handles");
  const legacyErr = on("legacy");
  const shown = (h?: string | null) => (h ?? "").trim().replace(/^@/, "");
  const describe = (own: string | undefined, id: string) =>
    own ? id : handlesErr ? "handles_msg" : undefined;
  const done = props.done && Object.hasOwn(DONE, props.done) ? DONE[props.done] : undefined;
  const topAlert =
    err?.field === "form"
      ? err.text
      : err && err.field !== "legacy"
        ? "Check the part marked below."
        : undefined;
  return (
    <AuthShell
      wide
      aside={
        <div className={s.topActions}>
          {settings ? (
            <Link href="/dashboard" className={s.topLink}>
              Dashboard
            </Link>
          ) : null}
          <SignOutButton />
        </div>
      }
    >
      <h1 className={s.title}>{settings ? "Settings" : "Finish setup"}</h1>
      <p className={s.lede}>
        {settings
          ? "Your handles and what June knows about you."
          : `Hi ${props.name}. Add your handles, then connect Monid. June learns the rest from your posts.`}
      </p>
      <Alert text={topAlert} />
      {done && !err ? <p className={s.notice}>{done}</p> : null}

      <form className={s.form} method="post" action="/auth/setup" autoComplete="off">
        {settings ? <input type="hidden" name="from" value="settings" /> : null}

        <section className={s.group} aria-labelledby="g-accounts">
          <h2 id="g-accounts" className={s.groupTitle}>
            {settings ? null : <span className={s.groupNum}>1</span>}
            Where you post
          </h2>
          <p className={s.groupHint}>June reads your public posts. It never asks for a password.</p>
          <fieldset className={s.fieldset}>
            <legend className={s.srOnly}>Your handles</legend>
            <div className={s.pair}>
              <div>
                <label className={s.srOnly} htmlFor="x_handle">
                  X handle
                </label>
                <div className={s.at}>
                  <span className={s.atSign} aria-hidden="true">
                    @
                  </span>
                  <input
                    id="x_handle"
                    name="x_handle"
                    type="text"
                    className={s.input}
                    maxLength={31}
                    placeholder="X handle"
                    defaultValue={shown(v.x)}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    aria-invalid={xErr || handlesErr ? true : undefined}
                    aria-describedby={describe(xErr, "x_msg")}
                  />
                </div>
                {xErr ? (
                  <p className={s.msg} id="x_msg">
                    {xErr}
                  </p>
                ) : null}
              </div>
              <div>
                <label className={s.srOnly} htmlFor="ig_handle">
                  Instagram handle
                </label>
                <div className={s.at}>
                  <span className={s.atSign} aria-hidden="true">
                    @
                  </span>
                  <input
                    id="ig_handle"
                    name="ig_handle"
                    type="text"
                    className={s.input}
                    maxLength={31}
                    placeholder="Instagram handle"
                    defaultValue={shown(v.ig)}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    aria-invalid={igErr || handlesErr ? true : undefined}
                    aria-describedby={describe(igErr, "ig_msg")}
                  />
                </div>
                {igErr ? (
                  <p className={s.msg} id="ig_msg">
                    {igErr}
                  </p>
                ) : null}
              </div>
            </div>
            <label className={s.check} htmlFor={FIELD.startingFresh}>
              <input
                id={FIELD.startingFresh}
                name={FIELD.startingFresh}
                type="checkbox"
                defaultChecked={v.fresh ?? false}
              />
              <span>
                I’m just starting
                <small>No posts yet, or none worth learning from.</small>
              </span>
            </label>
            {handlesErr ? (
              <p className={s.msg} id="handles_msg">
                {handlesErr}
              </p>
            ) : null}
          </fieldset>
        </section>

        <section
          className={settings ? s.group : `${s.group} ${s.freshOnly}`}
          aria-labelledby="g-you"
        >
          <h2 id="g-you" className={s.groupTitle}>
            {settings ? null : <span className={s.groupNum}>2</span>}
            About you
          </h2>
          <p className={s.groupHint}>
            {settings
              ? "All optional. June also learns this from your posts."
              : "All optional. No posts yet, so a few hints help June’s first ideas sound like you."}
          </p>
          <div className={s.fields}>
            <div>
              <label className={s.label} htmlFor={FIELD.topics}>
                What do you post about?
              </label>
              <input
                id={FIELD.topics}
                name={FIELD.topics}
                type="text"
                className={s.input}
                required
                minLength={2}
                maxLength={200}
                placeholder="Home coffee, small-batch roasting"
                defaultValue={v.topics ?? ""}
                aria-invalid={on("topics") ? true : undefined}
                aria-describedby={on("topics") ? "topics_msg" : undefined}
              />
              <FieldMsg id="topics_msg" text={on("topics")} />
            </div>
            <div>
              <label className={s.label} htmlFor={FIELD.audience}>
                Who is it for? <span>· optional</span>
              </label>
              <input
                id={FIELD.audience}
                name={FIELD.audience}
                type="text"
                className={s.input}
                maxLength={160}
                placeholder="People who want better coffee at home"
                defaultValue={v.audience ?? ""}
                aria-invalid={on("audience") ? true : undefined}
                aria-describedby={on("audience") ? "audience_msg" : undefined}
              />
              <FieldMsg id="audience_msg" text={on("audience")} />
            </div>
            <Chips
              legend="What do you want most?"
              name={FIELD.goal}
              type="radio"
              options={GOALS.map((g) => ({ value: g, label: GOAL_LABEL[g] }))}
              checked={v.goal ? [v.goal] : []}
              error={on("goal")}
              required
            />
            <fieldset
              className={s.fieldset}
              aria-describedby={on("cadence") ? "cadence_msg" : undefined}
            >
              <legend className={s.label}>How often do you want to post?</legend>
              <div className={s.cadence}>
                <Chips
                  legend="Posts a week on X"
                  small
                  name={FIELD.cadenceX}
                  type="radio"
                  options={X_CADENCE.map((n) => ({
                    value: String(n),
                    label: n === 0 ? "None" : String(n),
                  }))}
                  checked={[String(v.cadenceX ?? 3)]}
                />
                <Chips
                  legend="Reels a week on Instagram"
                  small
                  name={FIELD.cadenceIg}
                  type="radio"
                  options={IG_CADENCE.map((n) => ({
                    value: String(n),
                    label: n === 0 ? "None" : String(n),
                  }))}
                  checked={[String(v.cadenceIg ?? 3)]}
                />
              </div>
              <FieldMsg id="cadence_msg" text={on("cadence")} />
            </fieldset>
            <Chips
              legend="How do you sound?"
              hint="Pick up to 4"
              name={FIELD.tone}
              type="checkbox"
              options={TONES.map((t) => ({ value: t, label: TONE_LABEL[t] }))}
              checked={v.tone ?? []}
              error={on("tone")}
            />
            <Chips
              legend="Where do you post most?"
              name={FIELD.mainPlatform}
              type="radio"
              options={MAIN_PLATFORMS.map((p) => ({ value: p, label: PLATFORM_LABEL[p] }))}
              checked={v.main ? [v.main] : []}
              error={on("platform")}
              required
            />
          </div>
        </section>

        <button type="submit" className={s.primary}>
          {settings ? "Save" : "Continue"}
        </button>
        <p className={s.fine}>You can change any of this later in Settings.</p>
      </form>

      {settings ? <LegacyBox error={legacyErr} keyHint={props.keyHint ?? null} /> : null}
    </AuthShell>
  );
}

function FieldMsg({ id, text }: { id: string; text?: string }) {
  return text ? (
    <p className={s.msg} id={id}>
      {text}
    </p>
  ) : null;
}

/** A row of tap targets: radio (pick one) or checkbox (pick several). */
function Chips(props: {
  legend: string;
  hint?: string;
  name: string;
  type: "radio" | "checkbox";
  options: { value: string; label: string }[];
  checked: string[];
  error?: string;
  required?: boolean;
  small?: boolean;
}) {
  const msgId = `${props.name}_msg`;
  return (
    <fieldset
      className={s.fieldset}
      aria-describedby={props.error ? msgId : undefined}
      aria-invalid={props.error ? true : undefined}
    >
      <legend className={props.small ? s.subLabel : s.label}>
        {props.legend}
        {props.hint ? <span> · {props.hint}</span> : null}
      </legend>
      <div className={s.chips}>
        {props.options.map((o, i) => (
          <label key={o.value} className={s.chip}>
            <input
              type={props.type}
              name={props.name}
              value={o.value}
              defaultChecked={props.checked.includes(o.value)}
              required={props.required && i === 0 ? true : undefined}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      <FieldMsg id={msgId} text={props.error} />
    </fieldset>
  );
}

/** Settings: move an account made before June had passwords (keyed by a Monid key) onto this login. */
function LegacyBox({ error, keyHint }: { error?: string; keyHint: string | null }) {
  return (
    <details className={s.legacy} open={error ? true : undefined}>
      <summary className={s.summary}>Moving from an older June account?</summary>
      <div className={s.help}>
        <p>
          Older June accounts signed in with a Monid key. Paste that key once and its ideas, voice
          and history move onto this account. New accounts don’t need a key.
        </p>
        {keyHint ? <p>This account already has an older key ending in {keyHint}.</p> : null}
        <form method="post" action="/auth/setup" autoComplete="off" className={s.legacyForm}>
          <input type="hidden" name="from" value="settings" />
          <input type="hidden" name="step" value="legacy" />
          <label className={s.label} htmlFor="monid_key">
            Old Monid key
          </label>
          <input
            id="monid_key"
            name="monid_key"
            type="password"
            className={s.input}
            required
            minLength={8}
            maxLength={512}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            data-1p-ignore
            data-lpignore="true"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "key_msg" : undefined}
          />
          <FieldMsg id="key_msg" text={error} />
          <button type="submit" className={s.secondary}>
            Move my old account
          </button>
          <p className={s.hint}>
            Lost it? Find it at{" "}
            <a href={MONID_SIGNUP_URL} target="_blank" rel="noopener noreferrer">
              app.monid.ai
            </a>
            .
          </p>
        </form>
      </div>
    </details>
  );
}
