import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common"
import { Actor, Public, SuperAdminOnly, type ActorContext } from "../../common/decorators"
import { InstanceService } from "./instance.service"
import { InstanceLearnersService } from "./instance-learners.service"
import { SearchPageQueryDto } from "../../common/search-page.dto"
import {
  CreateOrganizationDto,
  UpdateInstanceSettingsDto,
  UpdateOrganizationStatusDto,
} from "./dto/instance.dto"

@Controller("instance")
export class InstanceController {
  constructor(
    private readonly instanceService: InstanceService,
    private readonly learners: InstanceLearnersService,
  ) {}

  @Public()
  @Get("public")
  getPublicSettings() {
    return this.instanceService.getPublicSettings()
  }

  @SuperAdminOnly()
  @Get("settings")
  getSettings() {
    return this.instanceService.getSettings()
  }

  @SuperAdminOnly()
  @Get("status")
  getSystemStatus() {
    return this.instanceService.getSystemStatus()
  }

  @SuperAdminOnly()
  @Patch("settings")
  updateSettings(@Actor() actor: ActorContext, @Body() dto: UpdateInstanceSettingsDto) {
    return this.instanceService.updateSettings(actor, dto)
  }

  @SuperAdminOnly()
  @Get("organizations")
  listOrganizations() {
    return this.instanceService.listOrganizations()
  }

  @SuperAdminOnly()
  @Post("organizations")
  createOrganization(@Body() dto: CreateOrganizationDto) {
    return this.instanceService.createOrganization(dto)
  }

  @SuperAdminOnly()
  @Patch("organizations/:id")
  updateOrganization(
    @Param("id") id: string,
    @Actor() actor: ActorContext,
    @Body() dto: UpdateOrganizationStatusDto,
  ) {
    return this.instanceService.updateOrganization(id, actor, dto)
  }

  @SuperAdminOnly()
  @Get("learners")
  listLearners(@Query() query: SearchPageQueryDto) {
    return this.learners.list(query)
  }

  @SuperAdminOnly()
  @Post("learners/:id/block")
  @HttpCode(HttpStatus.OK)
  blockLearner(@Param("id", ParseUUIDPipe) id: string, @Actor() actor: ActorContext) {
    return this.learners.setBlocked(id, true, actor)
  }

  @SuperAdminOnly()
  @Post("learners/:id/unblock")
  @HttpCode(HttpStatus.OK)
  unblockLearner(@Param("id", ParseUUIDPipe) id: string, @Actor() actor: ActorContext) {
    return this.learners.setBlocked(id, false, actor)
  }
}
