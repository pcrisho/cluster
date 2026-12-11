import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AccessRole, Prisma } from "@prisma/client";
import { audit } from "../../common/audit.helper";
import { bestEffort } from "../../common/best-effort";
import type { ActorContext, AuthenticatedUser } from "../../common/decorators";
import { loadInstanceSettings } from "../../common/instance-settings";
import { PrismaService } from "../../prisma/prisma.service";
import { NotificationService } from "../notification/notification.service";
import type { PartitionScope } from "../org/partition";
import { PartitionService } from "../org/partition.service";
import {
  CreateCommentReplyDto,
  CreateCommentThreadDto,
  UpdatePageCommentDto,
} from "./dto/page-comments.dto";
import {
  canDeleteComment,
  canEditComment,
  canResolveThread,
  formatCommentSnippet,
  groupReactions,
  isAllowedReactionEmoji,
  selectNotificationRecipients,
  type ReactionSummary,
} from "./page-comments";
import {
  resolveCommentsPolicy,
  type CommentsPolicy,
} from "./page-comments-policy";
import { KnowCommentsGateway } from "./know-comments.gateway";
import { SpaceAccessService } from "./space-access.service";

const AUTHOR_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  avatarUrl: true,
} as const;

const REACTION_INCLUDE = {
  select: {
    emoji: true,
    userId: true,
    user: { select: { id: true, firstName: true, lastName: true } },
  },
} as const;

const COMMENT_INCLUDE = {
  author: { select: AUTHOR_SELECT },
  resolvedBy: { select: AUTHOR_SELECT },
  reactions: REACTION_INCLUDE,
} as const;

const THREAD_INCLUDE = {
  ...COMMENT_INCLUDE,
  replies: {
    orderBy: { createdAt: "asc" as const },
    include: COMMENT_INCLUDE,
  },
} as const;

type CommentRow = Prisma.PageCommentGetPayload<{
  include: typeof COMMENT_INCLUDE;
}>;
type ThreadRow = Prisma.PageCommentGetPayload<{
  include: typeof THREAD_INCLUDE;
}>;

export interface PageCommentAuthorDto {
  id: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
}

export interface PageCommentAnchorDto {
  quote: string;
  prefix: string | null;
  suffix: string | null;
  relStart: string | null;
  relEnd: string | null;
}

export interface PageCommentItemDto {
  id: string;
  pageId: string;
  parentId: string | null;
  body: string;
  mentionedUserIds: string[];
  author: PageCommentAuthorDto;
  editedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  reactions: ReactionSummary[];
  canEdit: boolean;
  canDelete: boolean;
}

export interface PageCommentThreadDto extends PageCommentItemDto {
  anchor: PageCommentAnchorDto | null;
  resolvedAt: Date | null;
  resolvedBy: PageCommentAuthorDto | null;
  canResolve: boolean;
  replies: PageCommentItemDto[];
}

@Injectable()
export class PageCommentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SpaceAccessService,
    private readonly partition: PartitionService,
    private readonly notifications: NotificationService,
    private readonly gateway: KnowCommentsGateway,
  ) {}

  async list(
    user: AuthenticatedUser,
    pageId: string,
    status: "open" | "resolved" | "all" = "open",
  ) {
    const { role, policy } = await this.loadPageAndPolicy(user, pageId);

    const where: Prisma.PageCommentWhereInput = {
      pageId,
      parentId: null,
      ...(status === "open"
        ? { resolvedAt: null }
        : status === "resolved"
          ? { resolvedAt: { not: null } }
          : {}),
    };

    const [threads, openCount, resolvedCount] = await Promise.all([
      this.prisma.pageComment.findMany({
        where,
        orderBy: { createdAt: "asc" },
        include: THREAD_INCLUDE,
      }),
      this.prisma.pageComment.count({
        where: { pageId, parentId: null, resolvedAt: null },
      }),
      this.prisma.pageComment.count({
        where: { pageId, parentId: null, resolvedAt: { not: null } },
      }),
    ]);

    return {
      success: true,
      data: {
        policy,
        counts: { open: openCount, resolved: resolvedCount },
        threads: threads.map((t) => this.toThreadDto(t, user.id, role)),
      },
    };
  }

  async createThread(
    user: AuthenticatedUser,
    pageId: string,
    dto: CreateCommentThreadDto,
    scope: PartitionScope,
  ) {
    const { page, role, policy } = await this.loadPageAndPolicy(user, pageId);
    this.assertCanComment(policy);

    const mentionedUserIds = await this.filterReadableUsers(
      user.orgId,
      pageId,
      dto.mentionUserIds ?? [],
      scope,
    );

    const created = await this.prisma.pageComment.create({
      data: {
        pageId,
        authorId: user.id,
        body: dto.body,
        mentionedUserIds,
        ...(dto.anchor
          ? {
              anchorQuote: dto.anchor.quote,
              anchorPrefix: dto.anchor.prefix ?? null,
              anchorSuffix: dto.anchor.suffix ?? null,
              anchorRelStart: dto.anchor.relStart ?? null,
              anchorRelEnd: dto.anchor.relEnd ?? null,
            }
          : {}),
      },
      include: THREAD_INCLUDE,
    });

    const threadDto = this.toThreadDto(created, user.id, role);
    await bestEffort("know:comment:created ws", () =>
      this.gateway.emit(pageId, "know:comment:created", {
        pageId,
        threadId: created.id,
        authorId: user.id,
      }),
    );
    await this.notifyAfterCreate({
      actor: created.author,
      page,
      threadId: created.id,
      commentId: created.id,
      body: created.body,
      kind: "thread",
      mentionedUserIds,
    });

    return { success: true, data: threadDto };
  }

  async createReply(
    user: AuthenticatedUser,
    pageId: string,
    threadId: string,
    dto: CreateCommentReplyDto,
    scope: PartitionScope,
  ) {
    const { page, role, policy } = await this.loadPageAndPolicy(user, pageId);
    this.assertCanComment(policy);

    const thread = await this.prisma.pageComment.findFirst({
      where: { id: threadId, pageId },
      select: {
        id: true,
        parentId: true,
        authorId: true,
        replies: { select: { authorId: true } },
      },
    });
    if (!thread) throw new NotFoundException("Comment thread not found");
    if (thread.parentId !== null) {
      throw new BadRequestException("Cannot reply to a reply");
    }

    const mentionedUserIds = await this.filterReadableUsers(
      user.orgId,
      pageId,
      dto.mentionUserIds ?? [],
      scope,
    );

    const reply = await this.prisma.pageComment.create({
      data: {
        pageId,
        parentId: thread.id,
        authorId: user.id,
        body: dto.body,
        mentionedUserIds,
      },
      include: COMMENT_INCLUDE,
    });

    const participantIds = [
      thread.authorId,
      ...thread.replies.map((r) => r.authorId),
    ];
    await bestEffort("know:comment:replied ws", () =>
      this.gateway.emit(pageId, "know:comment:replied", {
        pageId,
        threadId: thread.id,
        commentId: reply.id,
        authorId: user.id,
      }),
    );
    await this.notifyAfterCreate({
      actor: reply.author,
      page,
      threadId: thread.id,
      commentId: reply.id,
      body: reply.body,
      kind: "reply",
      mentionedUserIds,
      threadParticipantIds: participantIds,
    });

    return { success: true, data: this.toCommentDto(reply, user.id, role) };
  }

  async update(
    user: AuthenticatedUser,
    pageId: string,
    commentId: string,
    dto: UpdatePageCommentDto,
    scope: PartitionScope,
  ) {
    const { role, policy } = await this.loadPageAndPolicy(user, pageId);
    this.assertCanComment(policy);

    const existing = await this.prisma.pageComment.findFirst({
      where: { id: commentId, pageId },
      select: { id: true, authorId: true },
    });
    if (!existing) throw new NotFoundException("Comment not found");
    if (!canEditComment(existing.authorId === user.id)) {
      throw new ForbiddenException("Only the comment author can edit it");
    }

    const mentionedUserIds =
      dto.mentionUserIds !== undefined
        ? await this.filterReadableUsers(
            user.orgId,
            pageId,
            dto.mentionUserIds,
            scope,
          )
        : undefined;

    const updated = await this.prisma.pageComment.update({
      where: { id: commentId },
      data: {
        body: dto.body,
        ...(mentionedUserIds !== undefined ? { mentionedUserIds } : {}),
        editedAt: new Date(),
      },
      include: COMMENT_INCLUDE,
    });

    await bestEffort("know:comment:updated ws", () =>
      this.gateway.emit(pageId, "know:comment:updated", {
        pageId,
        commentId: updated.id,
        parentId: updated.parentId,
        authorId: user.id,
      }),
    );

    return { success: true, data: this.toCommentDto(updated, user.id, role) };
  }

  async resolve(
    user: AuthenticatedUser,
    pageId: string,
    threadId: string,
    resolved: boolean,
  ) {
    const { role, policy } = await this.loadPageAndPolicy(user, pageId);
    this.assertCanComment(policy);

    const thread = await this.prisma.pageComment.findFirst({
      where: { id: threadId, pageId },
      select: { id: true, parentId: true, authorId: true },
    });
    if (!thread) throw new NotFoundException("Comment thread not found");
    if (thread.parentId !== null) {
      throw new BadRequestException(
        "Only root comment threads can be resolved",
      );
    }
    if (!canResolveThread(role, thread.authorId === user.id)) {
      throw new ForbiddenException(
        "You do not have permission to resolve this thread",
      );
    }

    const updated = await this.prisma.pageComment.update({
      where: { id: threadId },
      data: resolved
        ? { resolvedAt: new Date(), resolvedById: user.id }
        : { resolvedAt: null, resolvedById: null },
      include: THREAD_INCLUDE,
    });

    await bestEffort("know:comment:resolved ws", () =>
      this.gateway.emit(pageId, "know:comment:resolved", {
        pageId,
        threadId: updated.id,
        resolved,
        actorId: user.id,
      }),
    );

    return { success: true, data: this.toThreadDto(updated, user.id, role) };
  }

  async remove(
    user: AuthenticatedUser,
    actor: ActorContext,
    pageId: string,
    commentId: string,
  ) {
    // Deletion (self or MANAGER moderation) remains allowed even when a page/space is read-only,
    // as long as the org/instance feature is enabled.
    const { role } = await this.loadPageAndPolicy(user, pageId);

    const existing = await this.prisma.pageComment.findFirst({
      where: { id: commentId, pageId },
      select: {
        id: true,
        parentId: true,
        authorId: true,
        _count: { select: { replies: true } },
      },
    });
    if (!existing) throw new NotFoundException("Comment not found");
    if (!canDeleteComment(role, existing.authorId === user.id)) {
      throw new ForbiddenException(
        "You do not have permission to delete this comment",
      );
    }

    await this.prisma.pageComment.delete({ where: { id: commentId } });

    if (existing.authorId !== user.id) {
      await audit(this.prisma, {
        action: "PageComment.DELETE",
        actorId: actor.userId,
        organizationId: user.orgId,
        entityType: "PageComment",
        entityId: commentId,
        oldValues: {
          pageId,
          parentId: existing.parentId,
          authorId: existing.authorId,
          deletedReplies: existing._count.replies,
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });
    }

    await bestEffort("know:comment:deleted ws", () =>
      this.gateway.emit(pageId, "know:comment:deleted", {
        pageId,
        commentId,
        parentId: existing.parentId,
        isThread: existing.parentId === null,
        actorId: user.id,
      }),
    );

    return {
      commentId,
      parentId: existing.parentId,
      isThread: existing.parentId === null,
    };
  }

  async toggleReaction(
    user: AuthenticatedUser,
    pageId: string,
    commentId: string,
    emoji: string,
  ) {
    const { policy } = await this.loadPageAndPolicy(user, pageId);
    this.assertCanComment(policy);
    if (!isAllowedReactionEmoji(emoji)) {
      throw new BadRequestException("Reaction emoji is not allowed");
    }

    const comment = await this.prisma.pageComment.findFirst({
      where: { id: commentId, pageId },
      select: { id: true, parentId: true },
    });
    if (!comment) throw new NotFoundException("Comment not found");

    const existing = await this.prisma.pageCommentReaction.findUnique({
      where: {
        commentId_userId_emoji: { commentId, userId: user.id, emoji },
      },
      select: { id: true },
    });

    if (existing) {
      try {
        await this.prisma.pageCommentReaction.delete({
          where: { id: existing.id },
        });
      } catch (err) {
        if (
          !(
            err instanceof Prisma.PrismaClientKnownRequestError &&
            err.code === "P2025"
          )
        ) {
          throw err;
        }
      }
    } else {
      try {
        await this.prisma.pageCommentReaction.create({
          data: { commentId, userId: user.id, emoji },
        });
      } catch (err) {
        if (
          !(
            err instanceof Prisma.PrismaClientKnownRequestError &&
            err.code === "P2002"
          )
        ) {
          throw err;
        }
      }
    }

    const rows = await this.prisma.pageCommentReaction.findMany({
      where: { commentId },
      ...REACTION_INCLUDE,
    });

    const reactions = groupReactions(rows, user.id);
    await bestEffort("know:comment:reacted ws", () =>
      this.gateway.emit(pageId, "know:comment:reacted", {
        pageId,
        commentId,
        parentId: comment.parentId,
        actorId: user.id,
      }),
    );

    return {
      success: true,
      data: {
        commentId,
        parentId: comment.parentId,
        reactions,
      },
    };
  }

  async mentionables(
    user: AuthenticatedUser,
    pageId: string,
    query: string | undefined,
    scope: PartitionScope,
  ) {
    await this.loadPageAndPolicy(user, pageId);

    const q = query?.trim() ?? "";
    const like = q ? { contains: q, mode: "insensitive" as const } : undefined;
    const candidates = await this.prisma.user.findMany({
      where: {
        organizationId: user.orgId,
        isActive: true,
        learnerAccountId: null,
        ...(like
          ? { OR: [{ firstName: like }, { lastName: like }, { email: like }] }
          : {}),
        ...this.partition.peopleFilter(scope),
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        avatarUrl: true,
        role: true,
        isSuperAdmin: true,
      },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      take: 30,
    });

    const readable = await this.filterCandidatesWithReadAccess(
      user.orgId,
      pageId,
      candidates,
    );

    return {
      success: true,
      data: readable.slice(0, 12).map((u) => ({
        id: u.id,
        firstName: u.firstName,
        lastName: u.lastName,
        email: u.email,
        avatarUrl: u.avatarUrl,
      })),
    };
  }

  /** Verifies page READ access + featureEnabled (404 if unreadable, 403 if feature disabled). */
  async loadPageAndPolicy(user: AuthenticatedUser, pageId: string) {
    const { role, spaceRole } = await this.access.requirePage(
      user,
      pageId,
      "READ",
    );
    const [page, org, settings] = await Promise.all([
      this.prisma.page.findUniqueOrThrow({
        where: { id: pageId },
        select: {
          id: true,
          spaceId: true,
          title: true,
          status: true,
          authorId: true,
          commentsEnabled: true,
          space: { select: { commentsEnabled: true } },
        },
      }),
      this.prisma.organization.findUniqueOrThrow({
        where: { id: user.orgId },
        select: { knowCommentsEnabled: true },
      }),
      loadInstanceSettings(this.prisma),
    ]);

    const policy = resolveCommentsPolicy({
      instanceAllowed: settings.knowCommentsAllowed,
      orgEnabled: org.knowCommentsEnabled,
      spaceEnabled: page.space.commentsEnabled,
      pageEnabled: page.commentsEnabled,
      pageStatus: page.status,
    });

    if (!policy.featureEnabled) {
      throw new ForbiddenException({
        code: "KNOW_COMMENTS_DISABLED",
        message: "Comments are disabled in KNOW",
      });
    }

    return { page, role, spaceRole, policy };
  }

  private assertCanComment(policy: CommentsPolicy) {
    if (!policy.canComment) {
      throw new ForbiddenException({
        code: policy.readOnlyReason ?? "COMMENTS_READ_ONLY",
        message: "Comments are read-only on this page",
      });
    }
  }

  private toCommentDto(
    row: CommentRow,
    currentUserId: string,
    role: AccessRole,
  ): PageCommentItemDto {
    const isAuthor = row.authorId === currentUserId;
    return {
      id: row.id,
      pageId: row.pageId,
      parentId: row.parentId,
      body: row.body,
      mentionedUserIds: row.mentionedUserIds,
      author: row.author,
      editedAt: row.editedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      reactions: groupReactions(row.reactions, currentUserId),
      canEdit: canEditComment(isAuthor),
      canDelete: canDeleteComment(role, isAuthor),
    };
  }

  private toThreadDto(
    row: ThreadRow,
    currentUserId: string,
    role: AccessRole,
  ): PageCommentThreadDto {
    const base = this.toCommentDto(row, currentUserId, role);
    return {
      ...base,
      anchor: row.anchorQuote
        ? {
            quote: row.anchorQuote,
            prefix: row.anchorPrefix,
            suffix: row.anchorSuffix,
            relStart: row.anchorRelStart,
            relEnd: row.anchorRelEnd,
          }
        : null,
      resolvedAt: row.resolvedAt,
      resolvedBy: row.resolvedBy,
      canResolve: canResolveThread(role, row.authorId === currentUserId),
      replies: row.replies.map((r) =>
        this.toCommentDto(r, currentUserId, role),
      ),
    };
  }

  private async filterReadableUsers(
    orgId: string,
    pageId: string,
    userIds: readonly string[],
    scope?: PartitionScope,
  ): Promise<string[]> {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return [];
    const candidates = await this.prisma.user.findMany({
      where: {
        id: { in: unique },
        organizationId: orgId,
        isActive: true,
        learnerAccountId: null,
        ...(scope ? this.partition.peopleFilter(scope) : {}),
      },
      select: {
        id: true,
        email: true,
        role: true,
        isSuperAdmin: true,
      },
    });
    const readable = await this.filterCandidatesWithReadAccess(
      orgId,
      pageId,
      candidates,
    );
    return readable.map((u) => u.id);
  }

  private async filterCandidatesWithReadAccess<
    T extends {
      id: string;
      email: string;
      role: AuthenticatedUser["role"];
      isSuperAdmin: boolean;
    },
  >(orgId: string, pageId: string, candidates: T[]): Promise<T[]> {
    const allowed = await Promise.all(
      candidates.map(async (c) => {
        try {
          await this.access.requirePage(
            {
              id: c.id,
              email: c.email,
              orgId,
              role: c.role,
              isSuperAdmin: c.isSuperAdmin,
              capabilities: [],
              modules: [],
              locale: "en",
              // Candidates come from the member list, which leaves external learners out.
              isExternal: false,
            },
            pageId,
            "READ",
          );
          return true;
        } catch {
          return false;
        }
      }),
    );
    return candidates.filter((_, idx) => allowed[idx]);
  }

  private async notifyAfterCreate(input: {
    actor: PageCommentAuthorDto;
    page: { id: string; spaceId: string; title: string; authorId: string };
    threadId: string;
    commentId: string;
    body: string;
    kind: "thread" | "reply";
    mentionedUserIds: readonly string[];
    threadParticipantIds?: readonly string[];
  }) {
    const candidateIds = [
      ...input.mentionedUserIds,
      ...(input.threadParticipantIds ?? []),
      ...(input.kind === "thread" ? [input.page.authorId] : []),
    ];
    const readableIds = new Set(
      await this.filterReadableUsers(
        (
          await this.prisma.page.findUniqueOrThrow({
            where: { id: input.page.id },
            select: { organizationId: true },
          })
        ).organizationId,
        input.page.id,
        candidateIds,
      ),
    );

    const recipients = selectNotificationRecipients({
      actorId: input.actor.id,
      kind: input.kind,
      mentionedUserIds: input.mentionedUserIds,
      threadParticipantIds: input.threadParticipantIds,
      pageAuthorId: input.page.authorId,
      readableUserIds: readableIds,
    });

    const actorName = `${input.actor.firstName} ${input.actor.lastName}`.trim();
    const pageTitle = input.page.title.trim() || "Untitled";
    const link = `/know/spaces/${input.page.spaceId}/${input.page.id}?comment=${input.threadId}`;
    const snippet = formatCommentSnippet(input.body);
    const basePayload = {
      pageId: input.page.id,
      spaceId: input.page.spaceId,
      threadId: input.threadId,
      commentId: input.commentId,
      params: { name: actorName, pageTitle },
    };

    if (recipients.mentioned.length > 0) {
      await bestEffort("know comment mention notification", () =>
        this.notifications.notifyMany(recipients.mentioned, {
          type: "know:comment:mentioned",
          title: `${actorName} mentioned you on "${pageTitle}"`,
          body: snippet,
          link,
          payload: basePayload,
        }),
      );
    }

    if (recipients.replied.length > 0) {
      await bestEffort("know comment reply notification", () =>
        this.notifications.notifyMany(recipients.replied, {
          type: "know:comment:replied",
          title: `${actorName} replied to a thread on "${pageTitle}"`,
          body: snippet,
          link,
          payload: basePayload,
        }),
      );
    }

    if (recipients.created.length > 0) {
      await bestEffort("know comment created notification", () =>
        this.notifications.notifyMany(recipients.created, {
          type: "know:comment:created",
          title: `${actorName} commented on "${pageTitle}"`,
          body: snippet,
          link,
          payload: basePayload,
        }),
      );
    }
  }
}
