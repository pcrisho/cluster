import { api } from "./api"

/** What a person lets an agent do. `spaceIds: null` = every space the person can use. */
export interface AgentGrant {
  canWrite: boolean
  spaceIds: string[] | null
}

/** What the signed-in person may offer an agent. */
export interface AgentOptions {
  canWrite: boolean
  spaces: { id: string; name: string }[]
  /** The address people give their agent. */
  mcpUrl: string
}

export interface AgentConnection {
  id: string
  name: string
  canWrite: boolean
  allSpaces: boolean
  spaceIds: string[]
  createdAt: string
  expiresAt: string
  lastUsedAt: string | null
  /** Only in the organization's list. */
  user?: {
    id: string
    firstName: string
    lastName: string
    avatarUrl: string | null
  }
}

/** An app that asks to connect, as the consent page shows it. The name is what the app calls itself. */
export interface OAuthReview extends AgentOptions {
  client: { name: string }
  /** Where the answer goes: a site, an app on this computer, or a desktop app by its scheme. */
  target: { kind: "site" | "computer" | "app"; name: string }
  wantsWrite: boolean
  denyUrl: string
}

/** AI agents connected to KNOW (docs/specs/mcp/know-agents). */
export const agentsApi = {
  options: () => api.get<AgentOptions>("/agents/options"),
  listOwn: () => api.get<AgentConnection[]>("/agents/connections"),
  /** ADMIN: everyone's in the organization, their own included. */
  listOrganization: () =>
    api.get<AgentConnection[]>("/agents/connections/organization"),
  /** The token comes back once; it is not kept anywhere. */
  createToken: (data: AgentGrant & { name: string; expiresInDays: number }) =>
    api.post<{ token: string; connection: AgentConnection }>(
      "/agents/tokens",
      data
    ),
  /** `query`: the one the app sent the person with. */
  reviewOAuth: (query: string) =>
    api.get<OAuthReview>(`/agents/oauth/request?${query}`),
  approveOAuth: (query: string, grant: AgentGrant) =>
    api.post<{ redirectTo: string }>("/agents/oauth/approve", {
      request: Object.fromEntries(new URLSearchParams(query)),
      grant,
    }),
  revoke: (id: string) => api.del<void>(`/agents/connections/${id}`),
}
