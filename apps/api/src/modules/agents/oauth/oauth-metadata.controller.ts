import { Controller, Get, Header } from "@nestjs/common";
import { Public } from "../../../common/decorators";
import { publicApiUrl } from "../../storage/file-url";
import { mcpUrl, webUrl } from "../agent-urls";
import { READ_SCOPE, WRITE_SCOPE } from "./oauth.service";

const scopes_supported = [READ_SCOPE, WRITE_SCOPE];

/**
 * How an app finds out where to sign the person in (RFC 9728, RFC 8414). Served at the root of the API's
 * address, outside `/api/v1`; the web relays the same paths, for one domain where the root is the web's.
 */
@Public()
@Controller(".well-known")
export class OAuthMetadataController {
  /** Also at the resource's own path, where clients look first. */
  @Get(["oauth-protected-resource", "oauth-protected-resource/*path"])
  @Header("Cache-Control", "public, max-age=300")
  resource() {
    return {
      resource: mcpUrl(),
      resource_name: "Cluster",
      authorization_servers: [webUrl()],
      bearer_methods_supported: ["header"],
      scopes_supported,
    };
  }

  @Get("oauth-authorization-server")
  @Header("Cache-Control", "public, max-age=300")
  server() {
    const api = `${publicApiUrl()}/oauth`;
    return {
      issuer: webUrl(),
      authorization_endpoint: `${webUrl()}/oauth/authorize`,
      token_endpoint: `${api}/token`,
      registration_endpoint: `${api}/register`,
      revocation_endpoint: `${api}/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      revocation_endpoint_auth_methods_supported: ["none"],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
      scopes_supported,
    };
  }
}
