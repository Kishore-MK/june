import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FinishSetup } from "@/site/auth/FinishSetup";
import { currentAccount } from "@/site/dashboard/current";
import { DashboardView } from "@/site/dashboard/DashboardView";
import { loadDashboard } from "@/site/dashboard/data";
import { ConnectMonid } from "@/site/onboarding/ConnectMonid";
import { monidConnected, needsSetup } from "@/site/onboarding/gate";
import { valuesFromAccount, valuesFromQuery } from "@/site/onboarding/values";

export const metadata: Metadata = {
  title: "Your dashboard",
  description: "Every idea June gave you, what you posted, and how it did.",
  robots: { index: false, follow: false },
};

type Search = Promise<Record<string, string | string[] | undefined>>;

/**
 * Signed out → /signin. No handles (and not "starting fresh") or no onboarding answers yet →
 * Finish setup. Right after it (`?setup=monid`), step 3: connect Monid unless already connected.
 * Otherwise the dashboard. No Monid key needed.
 */
export default async function DashboardPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const one = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : undefined);
  const account = await currentAccount();
  if (!account) redirect("/signin");
  if (needsSetup(account)) {
    const error = one("error");
    return (
      <FinishSetup
        mode="setup"
        name={account.name}
        error={error}
        values={error ? valuesFromQuery(one) : valuesFromAccount(account)}
      />
    );
  }
  if (one("setup") === "monid" && !(await monidConnected(account.id))) {
    return <ConnectMonid name={account.name} />;
  }
  const data = await loadDashboard(account.id);
  if (!data) redirect("/signin");
  return (
    <DashboardView
      data={data}
      account={{ name: account.name, username: account.username }}
      query={params}
    />
  );
}
