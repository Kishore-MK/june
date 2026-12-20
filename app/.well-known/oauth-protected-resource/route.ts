import { metadataCorsOptionsRequestHandler } from "mcp-handler";
import { protectedResourceResponse } from "@/auth/metadata";

// RFC 9728 protected resource metadata for <base>/mcp (the URL in our 401 challenge).
export function GET(req: Request): Response {
  return protectedResourceResponse(req);
}

export const OPTIONS = metadataCorsOptionsRequestHandler();
