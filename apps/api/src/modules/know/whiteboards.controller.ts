import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ModuleKey } from "@prisma/client";
import type { Response } from "express";
import {
  AllowFileCookie,
  CurrentUser,
  RequireModule,
  type AuthenticatedUser,
} from "../../common/decorators";
import { FileUpload } from "../storage/file-rules";
import {
  CreateWhiteboardDto,
  WhiteboardAssetDto,
  WhiteboardPreviewDto,
  WhiteboardPreviewQuery,
} from "./dto/whiteboard.dto";
import { WhiteboardsService } from "./whiteboards.service";

@RequireModule(ModuleKey.KNOW)
@Controller("know")
export class WhiteboardsController {
  constructor(private readonly boards: WhiteboardsService) {}

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Post("pages/:pageId/whiteboards")
  create(
    @Param("pageId") pageId: string,
    @Body() dto: CreateWhiteboardDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.boards.createEmbedded(user, pageId, dto);
  }

  @Get("whiteboards/:id")
  get(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.boards.get(user, id);
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Post("whiteboards/:id/assets")
  @HttpCode(HttpStatus.CREATED)
  @FileUpload("image")
  uploadAsset(
    @Param("id") id: string,
    @Body() dto: WhiteboardAssetDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.boards.uploadAsset(user, id, dto.fileId, file);
  }

  @Throttle({ default: { limit: 2000, ttl: 60000 } })
  @Get("whiteboards/:id/assets/:fileId")
  sendAsset(
    @Param("id") id: string,
    @Param("fileId") fileId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    return this.boards.sendAsset(user, id, fileId, res);
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Put("whiteboards/:id/preview")
  putPreview(
    @Param("id") id: string,
    @Body() dto: WhiteboardPreviewDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.boards.putPreview(user, id, dto);
  }

  /** Shown in an <img>: authenticates with the file cookie. */
  @AllowFileCookie()
  @Throttle({ default: { limit: 2000, ttl: 60000 } })
  @Get("whiteboards/:id/preview")
  sendPreview(
    @Param("id") id: string,
    @Query() query: WhiteboardPreviewQuery,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    return this.boards.sendPreview(
      user,
      id,
      query.theme ?? "light",
      query.v,
      res,
    );
  }
}
