/**
 * Discovery documents.
 * - RFC 8414 authorization server metadata, with the fields Claude and the MCP 2026-07-28 spec
 *   look for: code_challenge_methods_supported ["S256"], client_id_metadata_document_supported
 *   and "none" in token_endpoint_auth_methods_supported (Claude only picks CIMD when both are set).
 * - RFC 9728 protected resource metadata via mcp-handler's protectedResourceHandler.
 */
import { protectedResourceHandler } from "mcp-handler";
import { endpoints, issuer, resourceUrl } from "./config";
import { json } from "./http";

export function authorizationServerMetadata() {
  const e = endpoints();
  return {
    issuer: issuer(),
    authorization_endpoint: e.authorization,
    token_endpoint: e.token,
    registration_endpoint: e.registration,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    service_documentation: issuer(),
  };
}

export function authorizationServerMetadataResponse(): Response {
  return json(authorizationServerMetadata(), 200, { "Cache-Control": "public, max-age=3600" });
}

/** RFC 9728 document: resource = <base>/mcp, authorization_servers = [<base>]. */
export function protectedResourceResponse(req: Request): Response {
  return protectedResourceHandler({ authServerUrls: [issuer()], resourceUrl: resourceUrl() })(req);
}
