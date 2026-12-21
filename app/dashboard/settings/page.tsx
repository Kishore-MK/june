import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FinishSetup } from "@/site/auth/FinishSetup";
import { currentAccount } from "@/site/dashboard/current";

export const metadata: Metadata = {
  title: "Settings",
  robots: { index: false, follow: false },
};

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function SettingsPage({ searchParams }: { searchParams: Search }) {
  const account = await currentAccount();
  if (!account) redirect("/signin");
  const params = await searchParams;
  const one = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : undefined);
  const error = one("error");
  return (
    <FinishSetup
      mode={account.hasKey ? "settings" : "setup"}
      name={account.name}
      error={error}
      done={one("done")}
      keyHint={account.keyHint}
      x={error ? one("x") : account.xHandle}
      ig={error ? one("ig") : account.igHandle}
    />
  );
}
