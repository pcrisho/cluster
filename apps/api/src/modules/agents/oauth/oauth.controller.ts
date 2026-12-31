import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpException,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { Public } from "../../../common/decorators";
import { AgentThrottle } from "../agent-throttle";
import { OAuthClientsService } from "./oauth-clients.service";
import { OAuthService } from "./oauth.service";

const REGISTRATIONS_PER_MINUTE = 30;
const FAILURES_PER_MINUTE = 60;

/**
 * What apps call by themselves, with no person signed in. The providers reach us from few addresses for
 * everyone, so the global limit per address is off: registrations and failures count, renewals do not.
 */
@Public()
@SkipThrottle({ default: true, auth: true })
@Controller("oauth")
export class OAuthController {
  constructor(
    private readonly oauth: OAuthService,
    private readonly clients: OAuthClientsService,
    private readonly throttle: AgentThrottle,
  ) {}

  @Post("register")
  @Header("Cache-Control", "no-store")
  async register(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    await this.throttle.hit(
      res,
      `register:${req.ip}`,
      REGISTRATIONS_PER_MINUTE,
    );
    const client = await this.clients.register(body);
    return {
      client_id: client.id,
      client_id_issued_at: Math.floor(+client.createdAt / 1000),
      client_name: client.name,
      redirect_uris: client.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }

  @Post("token")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async token(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: Record<string, unknown> = {},
  ) {
    try {
      return await this.oauth.token(body);
    } catch (error) {
      if (error instanceof HttpException)
        await this.throttle.hit(res, `token:${req.ip}`, FAILURES_PER_MINUTE);
      throw error;
    }
  }

  @Post("revoke")
  @HttpCode(200)
  async revoke(@Body() body: Record<string, unknown> = {}) {
    await this.oauth.revoke(body.token);
  }
}
