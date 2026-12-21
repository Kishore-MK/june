import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FinishSetup } from "@/site/auth/FinishSetup";
import { currentAccount } from "@/site/dashboard/current";
import { DashboardView } from "@/site/dashboard/DashboardView";
import { loadDashboard } from "@/site/dashboard/data";

export const metadata: Metadata = {
  title: "Your dashboard",
  description: "Every idea June gave you, what you posted, and how it did.",
  robots: { index: false, follow: false },
};

type Search = Promise<Record<string, string | string[] | undefined>>;

/** Signed out → /signin. Signed in without a Monid key → Finish setup. Otherwise the dashboard. */
export default async function DashboardPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const one = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : undefined);
  const account = await currentAccount();
  if (!account) redirect("/signin");
  if (!account.hasKey) {
    const error = one("error");
    return (
      <FinishSetup
        mode="setup"
        name={account.name}
        error={error}
        x={error ? one("x") : account.xHandle}
        ig={error ? one("ig") : account.igHandle}
      />
    );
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
