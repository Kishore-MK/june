/**
 * Route handlers for /connect/[provider] (start), /connect/[provider]/callback and
 * /connect/[provider]/disconnect. The dashboard session decides who is connecting; the provider's
 * callback is tied to that creator through the stored state, never through a query parameter.
 */
import { db } from "@/db/client";
import { CONNECT_PROVIDERS, type ConnectProvider } from "@/db/schema";
import { syncAfterConnect } from "@/profile/sync";
import { isSameOrigin, redirectTo, sessionFromRequest } from "@/site/dashboard/session";
import {
  clientMetadata,
  deleteConnection,
  finishConnect,
  safeReturnTo,
  startConnect,
} from "./oauth";

type Params = { params: Promise<{ provider: string }> };

function providerOf(v: string): ConnectProvider | null {
  return (CONNECT_PROVIDERS as readonly string[]).includes(v) ? (v as ConnectProvider) : null;
}

/** First Monid fetch + profile stats right after connecting, within this budget. */
export const FIRST_SYNC_BUDGET_MS = 25_000;

export async function startRoute(req: Request, { params }: Params): Promise<Response> {
  const provider = providerOf((await params).provider);
  if (!provider) return redirectTo("/dashboard");
  const url = new URL(req.url);
  const creatorId = await sessionFromRequest(req);
  if (!creatorId) {
    return redirectTo(`/signin?next=${encodeURIComponent(`/connect/${provider}${url.search}`)}`);
  }
  try {
    const authUrl = await startConnect(
      creatorId,
      provider,
      safeReturnTo(url.searchParams.get("returnTo") ?? `/dashboard?connected=${provider}`),
      { db: db() },
    );
    return new Response(null, {
      status: 303,
      headers: { location: authUrl.toString(), "cache-control": "no-store" },
    });
  } catch (e) {
    console.error(`[connect] ${provider} start failed: ${e instanceof Error ? e.name : "error"}`);
    return redirectTo(`/dashboard?connect_error=${provider}`);
  }
}

export async function callbackRoute(req: Request, { params }: Params): Promise<Response> {
  const provider = providerOf((await params).provider);
  if (!provider) return redirectTo("/dashboard");
  const q = new URL(req.url).searchParams;
  try {
    const res = await finishConnect(
      provider,
      { code: q.get("code"), state: q.get("state"), iss: q.get("iss"), error: q.get("error") },
      { db: db() },
    );
    if (!res.ok) return redirectTo(`/dashboard?connect_error=${provider}`);
    if (provider === "monid") await syncAfterConnect(res.creatorId, FIRST_SYNC_BUDGET_MS);
    return redirectTo(res.returnTo);
  } catch (e) {
    console.error(
      `[connect] ${provider} callback failed: ${e instanceof Error ? e.name : "error"}`,
    );
    return redirectTo(`/dashboard?connect_error=${provider}`);
  }
}

export async function disconnectRoute(req: Request, { params }: Params): Promise<Response> {
  const provider = providerOf((await params).provider);
  if (!provider || !isSameOrigin(req)) return redirectTo("/dashboard");
  const creatorId = await sessionFromRequest(req);
  if (!creatorId) return redirectTo("/signin");
  await deleteConnection(db(), creatorId, provider);
  return redirectTo(`/dashboard?disconnected=${provider}`);
}

/** June's OAuth client metadata document (CIMD): the URL itself is June's client_id. */
export function clientMetadataRoute(): Response {
  return Response.json(clientMetadata(), {
    headers: { "cache-control": "public, max-age=300" },
  });
}
