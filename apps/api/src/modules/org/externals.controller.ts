import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Query,
} from "@nestjs/common";
import { UserRole } from "@prisma/client";
import {
  Actor,
  CurrentUser,
  Roles,
  type ActorContext,
  type AuthenticatedUser,
} from "../../common/decorators";
import { SearchPageQueryDto } from "../../common/search-page.dto";
import { ExternalsService } from "./externals.service";

/** The organization's external learners, for its ADMIN (docs/specs/grow/public-courses E10). */
@Controller("org/externals")
@Roles(UserRole.ADMIN)
export class ExternalsController {
  constructor(private readonly externals: ExternalsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: SearchPageQueryDto,
  ) {
    return this.externals.list(user.orgId, query);
  }

  @Delete(":userId")
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @Param("userId", ParseUUIDPipe) userId: string,
    @Actor() actor: ActorContext,
  ) {
    return this.externals.remove(actor.orgId, userId, actor);
  }
}
