import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common"
import { Prisma } from "@prisma/client"
import type { AuthenticatedUser } from "../../common/decorators"
import { PrismaService } from "../../prisma/prisma.service"
import { NotificationService } from "../notification/notification.service"
import { PartitionService } from "../org/partition.service"
import { ConnectGateway, type RealtimePostCommentPayload } from "./connect.gateway"
import { bestEffort } from "../../common/best-effort"
import { AUTHOR_SELECT } from "./post-access"
import { PostAccessService } from "./post-access.service"
import {
  CreateCommentDto,
  ListCommentsQueryDto,
  ReactCommentDto,
  UpdateCommentDto,
} from "./dto/create-comment.dto"
import {
  MAX_MENTIONS_PER_COMMENT,
  canDeletePostComment,
  canEditPostComment,
  extractMentionIds,
  formatCommentSnippet,
  groupReactions,
  isAllowedReactionEmoji,
  selectPostCommentRecipients,
  type ReactionRow,
} from "./post-comments"

const DEFAULT_ROOT_LIMIT = 50
const FOCUS_ROOT_CAP = 100

const REACTION_INCLUDE = {
  select: {
    emoji: true,
    userId: true,
    user: { select: { id: true, firstName: true, lastName: true } },
  },
} as const

const COMMENT_INCLUDE = {
  author: { select: AUTHOR_SELECT },
  reactions: REACTION_INCLUDE,
} as const

interface RawCommentRow {
  id: string
  postId: string
  parentId: string | null
  body: string
  authorId: string
  editedAt: Date | null
  createdAt: Date
  updatedAt: Date
  author: {
    id: string
    firstName: string
    lastName: string
    avatarUrl: string | null
    role: string
  }
  reactions: ReactionRow[]
}

@Injectable()
export class CommentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: ConnectGateway,
    private readonly notifications: NotificationService,
    private readonly postAccess: PostAccessService,
    private readonly partition: PartitionService,
  ) {}

  async list(postId: string, user: AuthenticatedUser, query: ListCommentsQueryDto = {}) {
    const post = await this.postAccess.requireReadable(user, postId)
    const limit = query.limit ?? DEFAULT_ROOT_LIMIT

    const rootInclude = {
      ...COMMENT_INCLUDE,
      replies: {
        include: COMMENT_INCLUDE,
        orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }],
      },
    }

    let rootsDesc: (RawCommentRow & { replies: RawCommentRow[] })[] = []
    let remainingRoots = 0

    if (query.before) {
      const anchor = await this.prisma.postComment.findFirst({
        where: { id: query.before, postId, parentId: null },
        select: { id: true, createdAt: true },
      })
      if (!anchor) {
        return {
          success: true,
          data: [],
          meta: {
            totalComments: await this.prisma.postComment.count({ where: { postId } }),
            totalRoots: await this.prisma.postComment.count({ where: { postId, parentId: null } }),
            remainingRoots: 0,
            nextBefore: null,
            commentsEnabled: post.commentsEnabled,
          },
        }
      }
      const olderWhere: Prisma.PostCommentWhereInput = {
        postId,
        parentId: null,
        OR: [
          { createdAt: { lt: anchor.createdAt } },
          { createdAt: anchor.createdAt, id: { lt: anchor.id } },
        ],
      }
      const [olderTotal, page] = await Promise.all([
        this.prisma.postComment.count({ where: olderWhere }),
        this.prisma.postComment.findMany({
          where: olderWhere,
          include: rootInclude,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: limit,
        }),
      ])
      rootsDesc = page
      remainingRoots = Math.max(0, olderTotal - page.length)
    } else {
      const [totalRoots, latest] = await Promise.all([
        this.prisma.postComment.count({ where: { postId, parentId: null } }),
        this.prisma.postComment.findMany({
          where: { postId, parentId: null },
          include: rootInclude,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: limit,
        }),
      ])
      rootsDesc = latest
      remainingRoots = Math.max(0, totalRoots - latest.length)

      if (query.focusCommentId) {
        const focus = await this.prisma.postComment.findFirst({
          where: { id: query.focusCommentId, postId },
          select: { id: true, parentId: true },
        })
        const targetRootId = focus ? (focus.parentId ?? focus.id) : null
        if (targetRootId && !rootsDesc.some((r) => r.id === targetRootId)) {
          const targetRoot = await this.prisma.postComment.findFirst({
            where: { id: targetRootId, postId, parentId: null },
            select: { id: true, createdAt: true },
          })
          if (targetRoot) {
            const expanded = await this.prisma.postComment.findMany({
              where: {
                postId,
                parentId: null,
                OR: [
                  { createdAt: { gt: targetRoot.createdAt } },
                  { createdAt: targetRoot.createdAt, id: { gte: targetRoot.id } },
                ],
              },
              include: rootInclude,
              orderBy: [{ createdAt: "desc" }, { id: "desc" }],
              take: FOCUS_ROOT_CAP,
            })
            rootsDesc = expanded
            const oldest = expanded[expanded.length - 1]
            remainingRoots = oldest
              ? await this.prisma.postComment.count({
                  where: {
                    postId,
                    parentId: null,
                    OR: [
                      { createdAt: { lt: oldest.createdAt } },
                      { createdAt: oldest.createdAt, id: { lt: oldest.id } },
                    ],
                  },
                })
              : 0
          }
        }
      }
    }

    const roots = [...rootsDesc].reverse()
    const [totalComments, totalRoots] = await Promise.all([
      this.prisma.postComment.count({ where: { postId } }),
      this.prisma.postComment.count({ where: { postId, parentId: null } }),
    ])

    return {
      success: true,
      data: roots.map((root) => ({
        ...this.mapComment(root, user),
        replies: root.replies.map((reply) => this.mapComment(reply, user)),
      })),
      meta: {
        totalComments,
        totalRoots,
        remainingRoots,
        nextBefore: remainingRoots > 0 && roots.length > 0 ? roots[0].id : null,
        commentsEnabled: post.commentsEnabled,
      },
    }
  }

  async mentionables(postId: string, query: string | undefined, user: AuthenticatedUser) {
    const post = await this.postAccess.requireReadable(user, postId)
    const [scope, allowedIds] = await Promise.all([
      this.partition.scopeFor(user),
      post.restricted ? this.postAccess.recipientUserIds(postId, user.orgId) : Promise.resolve(null),
    ])

    if (allowedIds !== null && allowedIds.length === 0) {
      return { success: true, data: [] }
    }

    const q = query?.trim() ?? ""
    const like = q ? { contains: q, mode: "insensitive" as const } : undefined
    const users = await this.prisma.user.findMany({
      where: {
        organizationId: user.orgId,
        isActive: true,
        learnerAccountId: null,
        ...(allowedIds !== null ? { id: { in: allowedIds } } : {}),
        ...(like ? { OR: [{ firstName: like }, { lastName: like }, { email: like }] } : {}),
        ...this.partition.peopleFilter(scope),
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        avatarUrl: true,
      },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      take: 10,
    })

    return { success: true, data: users }
  }

  async create(postId: string, dto: CreateCommentDto, user: AuthenticatedUser) {
    const { id: userId, orgId } = user
    const post = await this.postAccess.requireReadable(user, postId)
    if (!post.commentsEnabled) {
      throw new ForbiddenException({
        code: "POST_COMMENTS_DISABLED",
        message: "Comments are disabled on this post",
      })
    }

    const trimmedBody = dto.body.trim()
    if (!trimmedBody) {
      throw new BadRequestException("Comment body cannot be empty")
    }

    let parentParticipantIds: string[] = []
    if (dto.parentId) {
      const parent = await this.prisma.postComment.findFirst({
        where: { id: dto.parentId, postId },
        select: {
          id: true,
          parentId: true,
          authorId: true,
          replies: { select: { authorId: true } },
        },
      })
      if (!parent) {
        throw new NotFoundException("Parent comment not found")
      }
      if (parent.parentId !== null) {
        throw new BadRequestException({
          code: "COMMENT_MAX_DEPTH",
          message: "Replies cannot be nested more than one level",
        })
      }
      parentParticipantIds = [parent.authorId, ...parent.replies.map((r) => r.authorId)]
    }

    const created = await this.prisma.postComment.create({
      data: {
        body: trimmedBody,
        postId,
        parentId: dto.parentId ?? null,
        authorId: userId,
      },
      include: COMMENT_INCLUDE,
    })

    const [commentsCount, recipients] = await Promise.all([
      this.prisma.postComment.count({ where: { postId } }),
      post.restricted ? this.postAccess.recipientUserIds(postId, orgId) : Promise.resolve(null),
    ])

    const realtimeComment = this.toRealtimePayload(created)
    await bestEffort("comment:created event", () =>
      this.gateway.emitCommentCreated(
        orgId,
        {
          postId,
          commentId: created.id,
          authorId: userId,
          commentsCount,
          comment: realtimeComment,
        },
        recipients,
      ),
    )

    const mentionedIds = [
      ...new Set([...extractMentionIds(trimmedBody), ...(dto.mentionUserIds ?? [])]),
    ].slice(0, MAX_MENTIONS_PER_COMMENT)

    await this.notifyAfterCreate({
      orgId,
      postId,
      postAuthorId: post.authorId,
      commentId: created.id,
      body: trimmedBody,
      kind: dto.parentId ? "reply" : "root",
      actor: created.author,
      mentionedUserIds: mentionedIds,
      threadParticipantIds: parentParticipantIds,
      restrictedRecipients: recipients,
    })

    const mapped = this.mapComment(created, user)
    return {
      success: true,
      data: dto.parentId ? mapped : { ...mapped, replies: [] },
      meta: { commentsCount },
    }
  }

  async update(commentId: string, dto: UpdateCommentDto, user: AuthenticatedUser) {
    const comment = await this.prisma.postComment.findFirst({
      where: { id: commentId, post: { organizationId: user.orgId } },
      select: { id: true, postId: true, parentId: true, authorId: true },
    })
    if (!comment) throw new NotFoundException("Comment not found")

    const post = await this.postAccess.requireReadable(user, comment.postId)
    if (!post.commentsEnabled) {
      throw new ForbiddenException({
        code: "POST_COMMENTS_DISABLED",
        message: "Comments are disabled on this post",
      })
    }
    if (!canEditPostComment(user.id, comment.authorId)) {
      throw new ForbiddenException("You are not allowed to edit this comment")
    }

    const trimmedBody = dto.body.trim()
    if (!trimmedBody) {
      throw new BadRequestException("Comment body cannot be empty")
    }

    const updated = await this.prisma.postComment.update({
      where: { id: commentId },
      data: { body: trimmedBody, editedAt: new Date() },
      include: COMMENT_INCLUDE,
    })

    const recipients = post.restricted
      ? await this.postAccess.recipientUserIds(comment.postId, user.orgId)
      : null
    await bestEffort("comment:updated event", () =>
      this.gateway.emitCommentUpdated(
        user.orgId,
        {
          postId: comment.postId,
          commentId: updated.id,
          parentId: updated.parentId,
          body: updated.body,
          editedAt: updated.editedAt!.toISOString(),
        },
        recipients,
      ),
    )

    return { success: true, data: this.mapComment(updated, user) }
  }

  async remove(commentId: string, user: AuthenticatedUser) {
    const comment = await this.prisma.postComment.findFirst({
      where: { id: commentId, post: { organizationId: user.orgId } },
      select: {
        id: true,
        postId: true,
        parentId: true,
        authorId: true,
        _count: { select: { replies: true } },
      },
    })
    if (!comment) throw new NotFoundException("Comment not found")

    const post = await this.postAccess.requireReadable(user, comment.postId)
    if (!canDeletePostComment(user, comment.authorId)) {
      throw new ForbiddenException("You are not allowed to delete this comment")
    }

    const deletedCount = 1 + (comment.parentId === null ? comment._count.replies : 0)
    await this.prisma.postComment.delete({ where: { id: commentId } })

    const [commentsCount, recipients] = await Promise.all([
      this.prisma.postComment.count({ where: { postId: comment.postId } }),
      post.restricted
        ? this.postAccess.recipientUserIds(comment.postId, user.orgId)
        : Promise.resolve(null),
    ])

    await bestEffort("comment:deleted event", () =>
      this.gateway.emitCommentDeleted(
        user.orgId,
        {
          postId: comment.postId,
          commentId: comment.id,
          parentId: comment.parentId,
          commentsCount,
        },
        recipients,
      ),
    )

    return { success: true, data: { deletedCount, commentsCount } }
  }

  async toggleReaction(commentId: string, dto: ReactCommentDto, user: AuthenticatedUser) {
    if (!isAllowedReactionEmoji(dto.emoji)) {
      throw new BadRequestException({
        code: "INVALID_REACTION_EMOJI",
        message: "Reaction emoji is not allowed",
      })
    }

    const comment = await this.prisma.postComment.findFirst({
      where: { id: commentId, post: { organizationId: user.orgId } },
      select: { id: true, postId: true, parentId: true },
    })
    if (!comment) throw new NotFoundException("Comment not found")

    const post = await this.postAccess.requireReadable(user, comment.postId)
    if (!post.commentsEnabled) {
      throw new ForbiddenException({
        code: "POST_COMMENTS_DISABLED",
        message: "Comments are disabled on this post",
      })
    }

    const removed = await this.prisma.postCommentReaction.deleteMany({
      where: { commentId, userId: user.id, emoji: dto.emoji },
    })
    const reacted = removed.count === 0
    if (reacted) {
      await this.prisma.postCommentReaction
        .create({ data: { commentId, userId: user.id, emoji: dto.emoji } })
        .catch((e) => {
          if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e
        })
    }

    const [rows, recipients] = await Promise.all([
      this.prisma.postCommentReaction.findMany({
        where: { commentId },
        ...REACTION_INCLUDE,
      }),
      post.restricted
        ? this.postAccess.recipientUserIds(comment.postId, user.orgId)
        : Promise.resolve(null),
    ])

    const reactions = groupReactions(rows, user.id)
    const neutralReactions = groupReactions(rows, "")

    await bestEffort("comment:reacted event", () =>
      this.gateway.emitCommentReacted(
        user.orgId,
        {
          postId: comment.postId,
          commentId: comment.id,
          parentId: comment.parentId,
          reactions: neutralReactions,
        },
        recipients,
      ),
    )

    return { success: true, data: { reacted, reactions } }
  }

  private mapComment(row: RawCommentRow, user: AuthenticatedUser) {
    return {
      id: row.id,
      postId: row.postId,
      parentId: row.parentId,
      body: row.body,
      authorId: row.authorId,
      author: row.author,
      editedAt: row.editedAt ? row.editedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      reactions: groupReactions(row.reactions, user.id),
      canEdit: canEditPostComment(user.id, row.authorId),
      canDelete: canDeletePostComment(user, row.authorId),
    }
  }

  private toRealtimePayload(row: RawCommentRow): RealtimePostCommentPayload {
    return {
      id: row.id,
      postId: row.postId,
      parentId: row.parentId,
      body: row.body,
      authorId: row.authorId,
      author: row.author,
      editedAt: row.editedAt ? row.editedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      reactions: groupReactions(row.reactions, ""),
    }
  }

  private async notifyAfterCreate(input: {
    orgId: string
    postId: string
    postAuthorId: string
    commentId: string
    body: string
    kind: "root" | "reply"
    actor: { id: string; firstName: string; lastName: string }
    mentionedUserIds: readonly string[]
    threadParticipantIds: readonly string[]
    restrictedRecipients: string[] | null
  }) {
    const candidateIds = [
      ...new Set([
        ...input.mentionedUserIds,
        ...input.threadParticipantIds,
        input.postAuthorId,
      ]),
    ]
    if (candidateIds.length === 0) return

    let readableUserIds: Set<string>
    if (input.restrictedRecipients !== null) {
      readableUserIds = new Set(input.restrictedRecipients)
    } else {
      const active = await this.prisma.user.findMany({
        where: {
          organizationId: input.orgId,
          isActive: true,
          learnerAccountId: null,
          id: { in: candidateIds },
        },
        select: { id: true },
      })
      readableUserIds = new Set(active.map((u) => u.id))
    }

    const recipients = selectPostCommentRecipients({
      actorId: input.actor.id,
      kind: input.kind,
      mentionedUserIds: input.mentionedUserIds,
      threadParticipantIds: input.threadParticipantIds,
      postAuthorId: input.postAuthorId,
      readableUserIds,
    })

    const actorName = `${input.actor.firstName} ${input.actor.lastName}`.trim()
    const snippet = formatCommentSnippet(input.body)
    const link = `/connect/feed?post=${input.postId}&comment=${input.commentId}`
    const basePayload = {
      postId: input.postId,
      commentId: input.commentId,
      params: { name: actorName },
    }

    if (recipients.mentioned.length > 0) {
      await bestEffort("connect comment mention notification", () =>
        this.notifications.notifyMany(recipients.mentioned, {
          type: "connect:comment:mentioned",
          title: `${actorName} mentioned you in a comment`,
          body: snippet,
          link,
          payload: basePayload,
        }),
      )
    }

    if (recipients.replied.length > 0) {
      await bestEffort("connect comment reply notification", () =>
        this.notifications.notifyMany(recipients.replied, {
          type: "connect:comment:replied",
          title: `${actorName} replied to your comment`,
          body: snippet,
          link,
          payload: basePayload,
        }),
      )
    }

    if (recipients.created.length > 0) {
      await bestEffort("connect comment created notification", () =>
        this.notifications.notifyMany(recipients.created, {
          type: "connect:comment:created",
          title: `${actorName} commented on your post`,
          body: snippet,
          link,
          payload: basePayload,
        }),
      )
    }
  }
}
