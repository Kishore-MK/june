/** Server-component helper: the signed-in account for this request, from the june_dash cookie. */
import { cookies } from "next/headers";
import { type Account, loadAccount } from "@/auth/accounts";
import { readSession, SESSION_COOKIE } from "@/auth/sessions";

export async function currentAccount(): Promise<Account | null> {
  const creatorId = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
  return creatorId ? loadAccount(creatorId) : null;
}
