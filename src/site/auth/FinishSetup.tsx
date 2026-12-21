import Link from "next/link";
import { MONID_KEY_GUIDE_URL, MONID_SIGNUP_URL } from "@/auth/page";
import { SETUP_MESSAGES, type SetupError, setupField } from "@/auth/setup";
import { Alert, AuthShell, SignOutButton } from "./AuthShell";
import s from "./auth.module.css";

const EXTRA_ERRORS: Record<string, string> = {
  slow: "Too many tries. Wait a few minutes, then try again.",
  expired: "That form expired. Try again.",
};

function setupError(code: string | undefined): { field: string; text: string } | undefined {
  if (!code) return undefined;
  if (Object.hasOwn(SETUP_MESSAGES, code)) {
    const c = code as SetupError;
    return { field: setupField(c), text: SETUP_MESSAGES[c] };
  }
  if (Object.hasOwn(EXTRA_ERRORS, code)) return { field: "form", text: EXTRA_ERRORS[code] ?? "" };
  return undefined;
}

/**
 * Monid key + handles. `mode="setup"` is the Finish setup screen (key required);
 * `mode="settings"` changes them later (blank key keeps the current one).
 */
export function FinishSetup(props: {
  mode: "setup" | "settings";
  name: string;
  error?: string;
  done?: string;
  keyHint?: string | null;
  x?: string | null;
  ig?: string | null;
}) {
  const settings = props.mode === "settings";
  const err = setupError(props.error);
  const on = (field: string) => (err?.field === field ? err.text : undefined);
  const keyErr = on("key");
  const xErr = on("x");
  const igErr = on("ig");
  const handlesErr = on("handles");
  const shown = (v?: string | null) => (v ?? "").trim().replace(/^@/, "");
  const describe = (own: string | undefined, id: string) =>
    own ? id : handlesErr ? "handles_msg" : undefined;
  return (
    <AuthShell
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
          ? "Change the Monid key June uses for you, or your handles."
          : `Hi ${props.name}. June reads public posts through your own Monid key, so add it once.`}
      </p>
      <Alert
        text={err?.field === "form" ? err.text : err ? "Check the field marked below." : undefined}
      />
      {props.done === "saved" && !err ? <p className={s.notice}>Saved.</p> : null}
      <form className={s.form} method="post" action="/auth/setup" autoComplete="off">
        {settings ? <input type="hidden" name="from" value="settings" /> : null}
        <div className={s.fields}>
          <div>
            <label className={s.label} htmlFor="monid_key">
              {settings ? "New Monid key" : "Monid key"}
            </label>
            <input
              id="monid_key"
              name="monid_key"
              type="password"
              className={s.input}
              required={!settings}
              minLength={8}
              maxLength={512}
              placeholder={
                settings && props.keyHint ? `Current key ends in ${props.keyHint}` : "monid_live_…"
              }
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              data-1p-ignore
              data-lpignore="true"
              aria-invalid={keyErr ? true : undefined}
              aria-describedby={keyErr ? "key_msg" : undefined}
            />
            {keyErr ? (
              <p className={s.msg} id="key_msg">
                {keyErr}
              </p>
            ) : settings ? (
              <p className={s.hint}>Leave it empty to keep your current key.</p>
            ) : null}
            <details className={s.details}>
              <summary className={s.summary}>No key yet? Get one free</summary>
              <div className={s.help}>
                <ol>
                  <li>
                    Sign up at{" "}
                    <a href={MONID_SIGNUP_URL} target="_blank" rel="noopener noreferrer">
                      monid.ai
                    </a>
                    . New accounts get free credit.
                  </li>
                  <li>Create an API key.</li>
                  <li>Paste it here.</li>
                </ol>
                <p>
                  <a href={MONID_KEY_GUIDE_URL} target="_blank" rel="noopener noreferrer">
                    Show me how ↗
                  </a>
                </p>
              </div>
            </details>
          </div>
          <fieldset className={s.fieldset}>
            <legend className={s.label}>
              Your handles <span>· at least one</span>
            </legend>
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
                    defaultValue={shown(props.x)}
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
                    defaultValue={shown(props.ig)}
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
            {handlesErr ? (
              <p className={s.msg} id="handles_msg">
                {handlesErr}
              </p>
            ) : null}
          </fieldset>
        </div>
        <button type="submit" className={s.primary}>
          {settings ? "Save" : "Open my dashboard"}
        </button>
        <p className={s.fine}>Your key is encrypted and only used for your account.</p>
      </form>
    </AuthShell>
  );
}
