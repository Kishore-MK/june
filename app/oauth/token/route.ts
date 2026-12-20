import {
  BodyTooLargeError,
  corsPreflight,
  json,
  oauthError,
  readParams,
  repeatedParam,
} from "@/auth/http";
import { exchangeCode, GrantError, refreshTokens } from "@/auth/tokens";

// OAuth 2.1 token endpoint: authorization_code (PKCE S256) and refresh_token (rotating).
export async function POST(req: Request): Promise<Response> {
  let params: URLSearchParams | null;
  try {
    params = await readParams(req);
  } catch (err) {
    if (err instanceof BodyTooLargeError) return oauthError("invalid_request", "Body is too large");
    throw err;
  }
  if (!params)
    return oauthError(
      "invalid_request",
      "Send the parameters as application/x-www-form-urlencoded",
    );
  const dup = repeatedParam(params);
  if (dup) return oauthError("invalid_request", `${dup} was sent more than once`);

  try {
    switch (params.get("grant_type")) {
      case "authorization_code":
        return json(await exchangeCode(params));
      case "refresh_token":
        return json(await refreshTokens(params));
      case null:
        return oauthError("invalid_request", "grant_type is required");
      default:
        return oauthError("unsupported_grant_type", "Use authorization_code or refresh_token");
    }
  } catch (err) {
    if (err instanceof GrantError) {
      return oauthError(err.code, err.message, err.code === "invalid_client" ? 401 : 400);
    }
    throw err;
  }
}

export function OPTIONS(): Response {
  return corsPreflight();
}
