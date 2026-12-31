import { publicApiUrl } from "../storage/file-url";

/** The address people give their agent. */
export const mcpUrl = () => `${publicApiUrl()}/mcp`;

/** Where the MCP endpoint describes itself (RFC 9728): the root of its own address, followed by its path. */
export const resourceMetadataUrl = () => {
  const { origin, pathname } = new URL(mcpUrl());
  return `${origin}/.well-known/oauth-protected-resource${pathname}`;
};

/** The web's address: links to pages, and the authorization server's issuer. */
export const webUrl = () =>
  (process.env.WEB_URL || "http://localhost:3000").replace(/\/+$/, "");
