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
  Query,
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
  CreateCommentReplyDto,
  CreateCommentThreadDto,
  ListCommentsQueryDto,
  MentionablesQueryDto,
  ResolveCommentThreadDto,
  ToggleReactionDto,
  UpdatePageCommentDto,
} from "./dto/page-comments.dto";
import { PageCommentsService } from "./page-comments.service";

@RequireModule(ModuleKey.KNOW)
@Controller("know/pages/:pageId/comments")
export class PageCommentsController {
  constructor(
    private readonly comments: PageCommentsService,
    private readonly partition: PartitionService,
  ) {}

  @Get()
  list(
    @Param("pageId") pageId: string,
    @Query() query: ListCommentsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.comments.list(user, pageId, query.status ?? "open");
  }

  @Get("mentionables")
  async mentionables(
    @Param("pageId") pageId: string,
    @Query() query: MentionablesQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.comments.mentionables(
      user,
      pageId,
      query.q,
      await this.partition.scopeFor(user),
    );
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Post()
  async createThread(
    @Param("pageId") pageId: string,
    @Body() dto: CreateCommentThreadDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.comments.createThread(
      user,
      pageId,
      dto,
      await this.partition.scopeFor(user),
    );
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Post(":threadId/replies")
  async createReply(
    @Param("pageId") pageId: string,
    @Param("threadId") threadId: string,
    @Body() dto: CreateCommentReplyDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.comments.createReply(
      user,
      pageId,
      threadId,
      dto,
      await this.partition.scopeFor(user),
    );
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Patch(":commentId")
  async update(
    @Param("pageId") pageId: string,
    @Param("commentId") commentId: string,
    @Body() dto: UpdatePageCommentDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.comments.update(
      user,
      pageId,
      commentId,
      dto,
      await this.partition.scopeFor(user),
    );
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Patch(":threadId/resolve")
  resolve(
    @Param("pageId") pageId: string,
    @Param("threadId") threadId: string,
    @Body() dto: ResolveCommentThreadDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.comments.resolve(user, pageId, threadId, dto.resolved);
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Delete(":commentId")
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param("pageId") pageId: string,
    @Param("commentId") commentId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Actor() actor: ActorContext,
  ) {
    await this.comments.remove(user, actor, pageId, commentId);
  }

  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @Post(":commentId/reactions")
  @HttpCode(HttpStatus.OK)
  toggleReaction(
    @Param("pageId") pageId: string,
    @Param("commentId") commentId: string,
    @Body() dto: ToggleReactionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.comments.toggleReaction(user, pageId, commentId, dto.emoji);
  }
}
