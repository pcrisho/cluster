import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AgentConnectionsController } from "./agent-connections.controller";
import { AgentConnectionsService } from "./agent-connections.service";
import { AgentThrottle } from "./agent-throttle";
import { AgentToolsRegistry } from "./agent-tools.registry";
import { McpController } from "./mcp.controller";
import { McpService } from "./mcp.service";
import { ClientDocuments } from "./oauth/client-documents";
import { OAuthClientsService } from "./oauth/oauth-clients.service";
import { OAuthConsentController } from "./oauth/oauth-consent.controller";
import { OAuthMetadataController } from "./oauth/oauth-metadata.controller";
import { OAuthController } from "./oauth/oauth.controller";
import { OAuthService } from "./oauth/oauth.service";

/** AI agents that act for a person (docs/specs/mcp/know-agents). Features add their tools to the registry. */
@Module({
  imports: [AuthModule],
  controllers: [
    AgentConnectionsController,
    McpController,
    OAuthConsentController,
    OAuthController,
    OAuthMetadataController,
  ],
  providers: [
    AgentConnectionsService,
    AgentThrottle,
    AgentToolsRegistry,
    McpService,
    ClientDocuments,
    OAuthClientsService,
    OAuthService,
  ],
  exports: [AgentToolsRegistry],
})
export class AgentsModule {}
