import { registerClient } from "@/auth/clients";
import { BodyTooLargeError, corsPreflight, json, oauthError, readBodyText } from "@/auth/http";

// RFC 7591 Dynamic Client Registration for public clients (deprecated by MCP 2026-07-28 in
// favour of CIMD, but Claude still falls back to it).
export async function POST(req: Request): Promise<Response> {
  let body: unknown;
  try {
    body = JSON.parse(await readBodyText(req, 16 * 1024));
  } catch (err) {
    const why = err instanceof BodyTooLargeError ? "Body is too large" : "Body must be JSON";
    return oauthError("invalid_client_metadata", why);
  }
  const result = await registerClient(body);
  if (!result.ok) return oauthError(result.error, result.description);
  return json(result.body, 201);
}

export function OPTIONS(): Response {
  return corsPreflight();
}
