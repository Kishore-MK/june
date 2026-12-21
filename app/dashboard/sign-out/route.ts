import { clearedSessionCookie, isSameOrigin, redirectTo } from "@/site/dashboard/session";

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return redirectTo("/dashboard");
  return redirectTo("/dashboard", clearedSessionCookie());
}
