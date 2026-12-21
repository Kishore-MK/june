import Link from "next/link";
import type { ReactNode } from "react";
import s from "./auth.module.css";

/** The frame around every account screen: brand bar, centred white card on the grey page. */
export function AuthShell(props: {
  children: ReactNode;
  /** Right side of the top bar (a link or the sign-out button). */
  aside?: ReactNode;
  /** A wider card, for Finish setup and Settings. */
  wide?: boolean;
}) {
  return (
    <div className={s.page}>
      <header className={s.top}>
        <Link href="/" className={s.brand}>
          <span className={s.dot} aria-hidden="true" />
          June
        </Link>
        {props.aside}
      </header>
      <main className={s.main}>
        <div className={props.wide ? `${s.card} ${s.cardWide}` : s.card}>{props.children}</div>
      </main>
    </div>
  );
}

export function SignOutButton() {
  return (
    <form method="post" action="/auth/sign-out">
      <button type="submit" className={s.textBtn}>
        Sign out
      </button>
    </form>
  );
}

export function Alert({ text }: { text?: string }) {
  return text ? (
    <p className={s.alert} role="alert">
      {text}
    </p>
  ) : null;
}

/** Looks up our own message codes only: `?error=__proto__` must not reach the page as an object. */
export function pick(messages: Record<string, string>, code: string | undefined) {
  return code && Object.hasOwn(messages, code) ? messages[code] : undefined;
}
