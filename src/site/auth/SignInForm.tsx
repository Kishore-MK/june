import Link from "next/link";
import { PASSWORD_MIN } from "@/auth/password";
import { Alert, AuthShell, pick } from "./AuthShell";
import s from "./auth.module.css";

const SIGN_IN_ERRORS: Record<string, string> = {
  wrong: "Wrong username or password.",
  slow: "Too many tries. Wait a few minutes, then try again.",
  expired: "That form expired. Try again.",
};

const SIGN_UP_ERRORS: Record<string, string> = {
  name: "Add your name (up to 60 characters).",
  username: "Usernames are 3 to 24 letters, numbers, dots or underscores.",
  taken: "That username is taken. Try another.",
  short: `Use at least ${PASSWORD_MIN} characters. A short phrase works.`,
  long: "Keep the password under 128 characters.",
  common: "That password is too easy to guess. Try a short phrase.",
  slow: "Too many new accounts from your network. Try again later.",
  expired: "That form expired. Try again.",
};

const DONE: Record<string, string> = {
  "signed-out": "You're signed out.",
};

export function SignInScreen(props: { error?: string; done?: string; username?: string }) {
  const error = pick(SIGN_IN_ERRORS, props.error);
  const done = pick(DONE, props.done);
  return (
    <AuthShell
      aside={
        <Link href="/signup" className={s.topLink}>
          Create an account
        </Link>
      }
    >
      <h1 className={s.title}>Sign in to June</h1>
      <p className={s.lede}>See every idea June gave you and how it did.</p>
      <Alert text={error} />
      {done && !error ? <p className={s.notice}>{done}</p> : null}
      <form className={s.form} method="post" action="/auth/sign-in">
        <div className={s.fields}>
          <div>
            <label className={s.label} htmlFor="username">
              Username
            </label>
            <input
              id="username"
              name="username"
              type="text"
              className={s.input}
              required
              maxLength={24}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              defaultValue={props.username}
            />
          </div>
          <div>
            <label className={s.label} htmlFor="password">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              className={s.input}
              required
              maxLength={128}
              autoComplete="current-password"
            />
          </div>
        </div>
        <button type="submit" className={s.primary}>
          Sign in
        </button>
      </form>
      <p className={s.switch}>
        New here? <Link href="/signup">Create an account</Link>
      </p>
    </AuthShell>
  );
}

export function SignUpScreen(props: { error?: string; name?: string; username?: string }) {
  const code = props.error;
  const error = pick(SIGN_UP_ERRORS, code);
  const fieldError = (field: "name" | "username" | "password") => {
    if (!error) return undefined;
    if (field === "name" && code === "name") return error;
    if (field === "username" && (code === "username" || code === "taken")) return error;
    if (field === "password" && (code === "short" || code === "long" || code === "common")) {
      return error;
    }
    return undefined;
  };
  const formError =
    error && !["name", "username", "taken", "short", "long", "common"].includes(code ?? "");
  const nameErr = fieldError("name");
  const userErr = fieldError("username");
  const passErr = fieldError("password");
  return (
    <AuthShell
      aside={
        <Link href="/signin" className={s.topLink}>
          Sign in
        </Link>
      }
    >
      <h1 className={s.title}>Create your June account</h1>
      <p className={s.lede}>One account for June in Claude and on the web.</p>
      <Alert text={formError ? error : error ? "Check the field marked below." : undefined} />
      <form className={s.form} method="post" action="/auth/sign-up">
        <div className={s.fields}>
          <div>
            <label className={s.label} htmlFor="name">
              Name
            </label>
            <input
              id="name"
              name="name"
              type="text"
              className={s.input}
              required
              maxLength={60}
              autoComplete="name"
              defaultValue={props.name}
              aria-invalid={nameErr ? true : undefined}
              aria-describedby={nameErr ? "name_msg" : undefined}
            />
            {nameErr ? (
              <p className={s.msg} id="name_msg">
                {nameErr}
              </p>
            ) : null}
          </div>
          <div>
            <label className={s.label} htmlFor="username">
              Username
            </label>
            <input
              id="username"
              name="username"
              type="text"
              className={s.input}
              required
              minLength={3}
              maxLength={24}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              defaultValue={props.username}
              aria-invalid={userErr ? true : undefined}
              aria-describedby={userErr ? "username_msg" : "username_hint"}
            />
            {userErr ? (
              <p className={s.msg} id="username_msg">
                {userErr}
              </p>
            ) : (
              <p className={s.hint} id="username_hint">
                Letters, numbers, dots and underscores.
              </p>
            )}
          </div>
          <div>
            <label className={s.label} htmlFor="password">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              className={s.input}
              required
              minLength={PASSWORD_MIN}
              maxLength={128}
              autoComplete="new-password"
              aria-invalid={passErr ? true : undefined}
              aria-describedby={passErr ? "password_msg" : "password_hint"}
            />
            {passErr ? (
              <p className={s.msg} id="password_msg">
                {passErr}
              </p>
            ) : (
              <p className={s.hint} id="password_hint">
                At least {PASSWORD_MIN} characters. A short phrase is easiest to remember.
              </p>
            )}
          </div>
        </div>
        <button type="submit" className={s.primary}>
          Create account
        </button>
      </form>
      <p className={s.switch}>
        Have an account? <Link href="/signin">Sign in</Link>
      </p>
    </AuthShell>
  );
}
