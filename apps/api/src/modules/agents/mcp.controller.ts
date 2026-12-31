import {
  All,
  BadRequestException,
  Controller,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { Public, type AuthenticatedUser } from "../../common/decorators";
import { AgentConnectionsService } from "./agent-connections.service";
import { AgentThrottle } from "./agent-throttle";
import { resourceMetadataUrl } from "./agent-urls";
import { McpService } from "./mcp.service";

const CALLS_PER_MINUTE = 120;
const BAD_CREDENTIALS_PER_MINUTE = 60;

/**
 * The MCP endpoint. Public to the session guards because it takes only agent credentials, which in turn
 * open nothing else: a session token is refused here and an agent's is refused everywhere else.
 */
@Public()
@SkipThrottle({ default: true, auth: true })
@Controller("mcp")
export class McpController {
  constructor(
    private readonly connections: AgentConnectionsService,
    private readonly mcp: McpService,
    private readonly throttle: AgentThrottle,
  ) {}

  @All()
  async handle(@Req() req: Request, @Res() res: Response) {
    const user = await this.authenticate(req, res);
    await this.throttle.hit(
      res,
      `connection:${user.agent!.connectionId}`,
      CALLS_PER_MINUTE,
    );
    // A batch would count as one call.
    if (Array.isArray(req.body))
      throw new BadRequestException("Send one message per request");
    await this.mcp.handle(user, req, res);
  }

  private async authenticate(
    req: Request,
    res: Response,
  ): Promise<AuthenticatedUser> {
    const [, credential = null] =
      /^Bearer (\S+)$/i.exec(req.headers.authorization ?? "") ?? [];
    try {
      return await this.connections.authenticate(credential);
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        await this.throttle.hit(
          res,
          `ip:${req.ip}`,
          BAD_CREDENTIALS_PER_MINUTE,
        );
        res.setHeader(
          "WWW-Authenticate",
          `Bearer resource_metadata="${resourceMetadataUrl()}"${credential ? ', error="invalid_token"' : ""}`,
        );
      }
      throw error;
    }
  }
}
