import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from "@nestjs/common";
import { ModuleKey } from "@prisma/client";
import { Throttle } from "@nestjs/throttler";
import {
  Actor,
  CurrentUser,
  RequireModule,
  type ActorContext,
  type AuthenticatedUser,
} from "../../common/decorators";
import { PartitionService } from "../org/partition.service";
import {
  AddPageAccessDto,
  SetPageRestrictedDto,
  UpdatePageAccessDto,
} from "./dto/page-access.dto";
import { PageSharingService } from "./page-sharing.service";

@RequireModule(ModuleKey.KNOW)
@Controller("know/pages/:pageId/access")
export class PageSharingController {
  constructor(
    private readonly sharing: PageSharingService,
    private readonly partition: PartitionService,
  ) {}

  @Get()
  async list(
    @Param("pageId") pageId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.sharing.list(user, pageId, await this.partition.scopeFor(user));
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Patch()
  async setRestricted(
    @Param("pageId") pageId: string,
    @Body() dto: SetPageRestrictedDto,
    @CurrentUser() user: AuthenticatedUser,
    @Actor() actor: ActorContext,
  ) {
    return this.sharing.setRestricted(
      user,
      actor,
      pageId,
      dto.restricted,
      await this.partition.scopeFor(user),
    );
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Post()
  async add(
    @Param("pageId") pageId: string,
    @Body() dto: AddPageAccessDto,
    @CurrentUser() user: AuthenticatedUser,
    @Actor() actor: ActorContext,
  ) {
    return this.sharing.set(
      user,
      actor,
      pageId,
      dto,
      await this.partition.scopeFor(user),
    );
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Patch(":entryId")
  async setRole(
    @Param("pageId") pageId: string,
    @Param("entryId") entryId: string,
    @Body() dto: UpdatePageAccessDto,
    @CurrentUser() user: AuthenticatedUser,
    @Actor() actor: ActorContext,
  ) {
    return this.sharing.setRole(
      user,
      actor,
      pageId,
      entryId,
      dto.role,
      await this.partition.scopeFor(user),
    );
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Delete(":entryId")
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param("pageId") pageId: string,
    @Param("entryId") entryId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Actor() actor: ActorContext,
  ) {
    await this.sharing.remove(
      user,
      actor,
      pageId,
      entryId,
      await this.partition.scopeFor(user),
    );
  }
}
