import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FinishSetup } from "@/site/auth/FinishSetup";
import { currentAccount } from "@/site/dashboard/current";
import { valuesFromAccount, valuesFromQuery } from "@/site/onboarding/values";

export const metadata: Metadata = {
  title: "Settings",
  robots: { index: false, follow: false },
};

type Search = Promise<Record<string, string | string[] | undefined>>;

/** Handles and onboarding answers, plus the "older June account" (legacy Monid key) box. */
export default async function SettingsPage({ searchParams }: { searchParams: Search }) {
  const account = await currentAccount();
  if (!account) redirect("/signin");
  const params = await searchParams;
  const one = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : undefined);
  const error = one("error");
  // Only form errors come back with the typed values; legacy key errors keep the saved answers.
  const echoed = error !== undefined && one("form") === "1";
  return (
    <FinishSetup
      mode="settings"
      name={account.name}
      error={error}
      done={one("done")}
      keyHint={account.keyHint}
      values={echoed ? valuesFromQuery(one) : valuesFromAccount(account)}
    />
  );
}
