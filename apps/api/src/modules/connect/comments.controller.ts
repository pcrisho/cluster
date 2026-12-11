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
} from "@nestjs/common"
import { Throttle } from "@nestjs/throttler"
import { ModuleKey } from "@prisma/client"
import { CurrentUser, RequireModule, type AuthenticatedUser } from "../../common/decorators"
import { CommentsService } from "./comments.service"
import {
  CreateCommentDto,
  ListCommentsQueryDto,
  ReactCommentDto,
  UpdateCommentDto,
} from "./dto/create-comment.dto"

@RequireModule(ModuleKey.CONNECT)
@Controller("connect")
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Throttle({ default: { limit: 300, ttl: 60000 } })
  @Get("posts/:id/comments")
  list(
    @Param("id") postId: string,
    @Query() query: ListCommentsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.comments.list(postId, user, query)
  }

  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @Get("posts/:id/mentionables")
  mentionables(
    @Param("id") postId: string,
    @Query("q") q: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.comments.mentionables(postId, q, user)
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Post("posts/:id/comments")
  create(
    @Param("id") postId: string,
    @Body() dto: CreateCommentDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.comments.create(postId, dto, user)
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Patch("comments/:id")
  update(
    @Param("id") id: string,
    @Body() dto: UpdateCommentDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.comments.update(id, dto, user)
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Delete("comments/:id")
  remove(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.comments.remove(id, user)
  }

  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @Post("comments/:id/reactions")
  @HttpCode(HttpStatus.OK)
  toggleReaction(
    @Param("id") id: string,
    @Body() dto: ReactCommentDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.comments.toggleReaction(id, dto, user)
  }
}
