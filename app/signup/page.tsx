import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignUpScreen } from "@/site/auth/SignInForm";
import { currentAccount } from "@/site/dashboard/current";

export const metadata: Metadata = {
  title: "Create your account",
  robots: { index: false, follow: false },
};

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function SignUpPage({ searchParams }: { searchParams: Search }) {
  if (await currentAccount()) redirect("/dashboard");
  const params = await searchParams;
  const one = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : undefined);
  return (
    <SignUpScreen
      error={one("error")}
      name={one("name")?.slice(0, 60)}
      username={one("username")?.slice(0, 24)}
    />
  );
}
