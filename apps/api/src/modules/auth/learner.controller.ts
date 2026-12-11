import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import {
  AllowExternal,
  CurrentUser,
  Public,
  type AuthenticatedUser,
} from "../../common/decorators";
import { clientOf, withSessionCookies } from "./auth.controller";
import { LearnerService } from "./learner.service";
import {
  LearnerJoinDto,
  LearnerProfileDto,
  LearnerSignupDto,
  LearnerSwitchDto,
} from "./dto/learner.dto";

/** Sign-up on a public course (docs/specs/grow/public-courses E7): no session; the course's switches decide. */
@Controller("public/courses")
export class LearnerSignupController {
  constructor(private readonly learners: LearnerService) {}

  /** `default` counts per address; `auth` per email (AppThrottlerGuard), whatever the address. */
  @Public()
  @Throttle({
    default: { limit: 5, ttl: 60000 },
    auth: { limit: 3, ttl: 60 * 60000 },
  })
  @Post(":id/signup")
  @HttpCode(HttpStatus.ACCEPTED)
  signup(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: LearnerSignupDto,
    @Req() req: Request,
  ) {
    return this.learners.signup(id, dto, clientOf(req));
  }
}

/** A signed-in external learner's account and organizations; employees get 403 EXTERNAL_ONLY. */
@AllowExternal()
@Controller("auth/learner")
export class LearnerController {
  constructor(private readonly learners: LearnerService) {}

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post("join")
  @HttpCode(HttpStatus.OK)
  async join(
    @Body() dto: LearnerJoinDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withSessionCookies(
      res,
      await this.learners.join(user, dto.courseId, clientOf(req)),
    );
  }

  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post("switch")
  @HttpCode(HttpStatus.OK)
  async switch(
    @Body() dto: LearnerSwitchDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withSessionCookies(
      res,
      await this.learners.switch(user, dto.organizationId, clientOf(req)),
    );
  }

  @Get("organizations")
  organizations(@CurrentUser() user: AuthenticatedUser) {
    return this.learners.organizations(user);
  }

  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Patch("me")
  updateProfile(
    @Body() dto: LearnerProfileDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.learners.updateProfile(user, dto);
  }
}
