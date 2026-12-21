import Link from "next/link";
import { connectPath } from "@/connect";
import { AuthShell, SignOutButton } from "@/site/auth/AuthShell";
import s from "@/site/auth/auth.module.css";

/** Where the Connect button sends the creator: Monid's sign-in, then back to the dashboard. */
export const CONNECT_MONID_HREF = `${connectPath("monid")}?returnTo=${encodeURIComponent("/dashboard")}`;

/** Finish setup, step 3: connect Monid to June (OAuth, no key). Skippable. */
export function ConnectMonid({ name }: { name: string }) {
  return (
    <AuthShell aside={<SignOutButton />}>
      <p className={s.stepOf}>Step 3 of 3</p>
      <h1 className={s.title}>Connect Monid</h1>
      <p className={s.lede}>
        Thanks, {name}. June reads your public posts and trends through your Monid account. One
        sign-in, no keys.
      </p>
      <a className={`${s.primary} ${s.primaryLink}`} href={CONNECT_MONID_HREF}>
        Connect Monid
      </a>
      <p className={s.skip}>
        <Link href="/dashboard?setup=skipped" className={s.topLink}>
          Skip for now
        </Link>
      </p>
      <p className={s.fine}>You can connect or disconnect it any time on your dashboard.</p>
    </AuthShell>
  );
}
