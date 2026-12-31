import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { UserRole } from "@prisma/client";
import {
  Actor,
  CurrentUser,
  Roles,
  type ActorContext,
  type AuthenticatedUser,
} from "../../common/decorators";
import { AgentConnectionsService } from "./agent-connections.service";
import { mcpUrl } from "./agent-urls";
import { CreateAgentTokenDto } from "./dto/agent-connection.dto";

/** The agents a person connected, and for an ADMIN every agent of the organization. */
@Controller("agents")
export class AgentConnectionsController {
  constructor(private readonly connections: AgentConnectionsService) {}

  @Get("options")
  async options(@CurrentUser() user: AuthenticatedUser) {
    return { ...(await this.connections.options(user)), mcpUrl: mcpUrl() };
  }

  @Get("connections")
  list(@CurrentUser("id") userId: string) {
    return this.connections.listOwn(userId);
  }

  @Roles(UserRole.ADMIN)
  @Get("connections/organization")
  listOrganization(@CurrentUser("orgId") orgId: string) {
    return this.connections.listOrganization(orgId);
  }

  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post("tokens")
  createToken(
    @CurrentUser() user: AuthenticatedUser,
    @Actor() actor: ActorContext,
    @Body() dto: CreateAgentTokenDto,
  ) {
    return this.connections.createToken(user, actor, dto);
  }

  @Delete("connections/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  revoke(
    @CurrentUser() user: AuthenticatedUser,
    @Actor() actor: ActorContext,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.connections.revoke(user, actor, id);
  }
}
