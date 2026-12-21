import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignInScreen } from "@/site/auth/SignInForm";
import { currentAccount } from "@/site/dashboard/current";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
};

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function SignInPage({ searchParams }: { searchParams: Search }) {
  if (await currentAccount()) redirect("/dashboard");
  const params = await searchParams;
  const one = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : undefined);
  return (
    <SignInScreen
      error={one("error")}
      done={one("done")}
      username={one("username")?.slice(0, 24)}
    />
  );
}
