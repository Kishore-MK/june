import { disconnectClaude } from "@/site/dashboard/data";
import { isSameOrigin, redirectTo, sessionFromRequest } from "@/site/dashboard/session";

/** Signs Claude out of June: every token is revoked; memory and history stay. */
export async function POST(req: Request) {
  if (!isSameOrigin(req)) return redirectTo("/dashboard");
  const creatorId = await sessionFromRequest(req);
  if (!creatorId) return redirectTo("/signin");
  await disconnectClaude(creatorId);
  return redirectTo("/dashboard?done=disconnected");
}
