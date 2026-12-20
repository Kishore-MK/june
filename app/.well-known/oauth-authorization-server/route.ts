import { corsPreflight } from "@/auth/http";
import { authorizationServerMetadataResponse } from "@/auth/metadata";

// RFC 8414 authorization server metadata. Read lazily so the build never needs the environment.
export function GET(): Response {
  return authorizationServerMetadataResponse();
}

export function OPTIONS(): Response {
  return corsPreflight();
}
