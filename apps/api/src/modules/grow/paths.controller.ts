import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ModuleKey } from "@prisma/client";
import {
  Actor,
  CurrentUser,
  RequireModule,
  type ActorContext,
  type AuthenticatedUser,
} from "../../common/decorators";
import { CourseRequirementsService } from "./course-requirements.service";
import {
  CreatePathDto,
  SetPathCoursesDto,
  SetPrerequisitesDto,
  UpdatePathDto,
} from "./dto/path.dto";
import { PathsService } from "./paths.service";

/** Learning paths and course prerequisites. Path assignments live in AssignmentsController. */
@RequireModule(ModuleKey.GROW)
@Controller("grow")
export class PathsController {
  constructor(
    private readonly paths: PathsService,
    private readonly requirements: CourseRequirementsService,
  ) {}

  @Throttle({ default: { limit: 600, ttl: 60000 } })
  @Get("paths")
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.paths.list(user);
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Post("paths")
  create(
    @Body() dto: CreatePathDto,
    @CurrentUser() user: AuthenticatedUser,
    @Actor() actor: ActorContext,
  ) {
    return this.paths.create(user, actor, dto);
  }

  @Throttle({ default: { limit: 600, ttl: 60000 } })
  @Get("paths/:id")
  detail(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.paths.detail(user, id);
  }

  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @Patch("paths/:id")
  update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdatePathDto,
    @CurrentUser() user: AuthenticatedUser,
    @Actor() actor: ActorContext,
  ) {
    return this.paths.update(user, actor, id, dto);
  }

  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @Put("paths/:id/courses")
  setCourses(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: SetPathCoursesDto,
    @CurrentUser() user: AuthenticatedUser,
    @Actor() actor: ActorContext,
  ) {
    return this.paths.setCourses(user, actor, id, dto);
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Post("paths/:id/publish")
  @HttpCode(HttpStatus.OK)
  publish(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Actor() actor: ActorContext,
  ) {
    return this.paths.publish(user, actor, id);
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Post("paths/:id/archive")
  @HttpCode(HttpStatus.OK)
  archive(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Actor() actor: ActorContext,
  ) {
    return this.paths.archive(user, actor, id);
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Post("paths/:id/restore")
  @HttpCode(HttpStatus.OK)
  restore(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Actor() actor: ActorContext,
  ) {
    return this.paths.restore(user, actor, id);
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Delete("paths/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Actor() actor: ActorContext,
  ) {
    await this.paths.remove(user, actor, id);
  }

  @Throttle({ default: { limit: 600, ttl: 60000 } })
  @Get("courses/:id/prerequisites")
  prerequisites(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.requirements.list(user, id);
  }

  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @Put("courses/:id/prerequisites")
  setPrerequisites(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: SetPrerequisitesDto,
    @CurrentUser() user: AuthenticatedUser,
    @Actor() actor: ActorContext,
  ) {
    return this.requirements.set(user, actor, id, dto.courseIds);
  }
}
