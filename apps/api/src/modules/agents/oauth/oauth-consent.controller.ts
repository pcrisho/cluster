import { Body, Controller, Get, HttpCode, Post, Query } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  Actor,
  CurrentUser,
  type ActorContext,
  type AuthenticatedUser,
} from "../../../common/decorators";
import { ApproveOAuthDto, OAuthRequestDto } from "../dto/oauth-request.dto";
import { OAuthService } from "./oauth.service";

/** The person's side of OAuth, called by the web's consent page with their session token. */
@Controller("agents/oauth")
export class OAuthConsentController {
  constructor(private readonly oauth: OAuthService) {}

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Get("request")
  review(
    @CurrentUser() user: AuthenticatedUser,
    @Query() request: OAuthRequestDto,
  ) {
    return this.oauth.review(user, request);
  }

  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post("approve")
  @HttpCode(200)
  approve(
    @CurrentUser() user: AuthenticatedUser,
    @Actor() actor: ActorContext,
    @Body() { request, grant }: ApproveOAuthDto,
  ) {
    return this.oauth.approve(user, actor, request, grant);
  }
}
