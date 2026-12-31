import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AccessRole, Page, PageKind, PageStatus, Prisma } from "@prisma/client";
import { collectPageMentionIds, extractText } from "@cluster/editor-schema";
import { foreignWhiteboard, ownsWhiteboards } from "./whiteboard-pages";
import { WhiteboardsService } from "./whiteboards.service";
import { audit } from "../../common/audit.helper";
import { bestEffort } from "../../common/best-effort";
import type { AuthenticatedUser } from "../../common/decorators";
import { loadInstanceSettings } from "../../common/instance-settings";
import { PrismaService } from "../../prisma/prisma.service";
import { CollabClient } from "../collab/collab.client";
import { CreatePageDto } from "./dto/create-page.dto";
import { MovePageDto } from "./dto/move-page.dto";
import { UpdatePageDto } from "./dto/update-page.dto";
import { UpdatePageStatusDto } from "./dto/update-page-status.dto";
import { assertIconFields, assertPageContent } from "./know-validation";
import { toPageDto } from "./page-dto";
import { resolveCommentsPolicy } from "./page-comments-policy";
import { insertAt } from "./page-order";
import { pageDocumentName } from "./page-collab.provider";
import { KnowMediaService } from "./know-media.service";
import { KnowCommentsGateway } from "./know-comments.gateway";
import { pageOwner } from "./media-owner";
import { PageVersionsService } from "./page-versions.service";
import { SpaceAccessService } from "./space-access.service";

const STANDALONE_BOARD = {
  where: { isStandalone: true },
  select: { id: true },
} as const;

@Injectable()
export class PagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SpaceAccessService,
    private readonly versions: PageVersionsService,
    private readonly media: KnowMediaService,
    private readonly collab: CollabClient,
    private readonly commentsGateway: KnowCommentsGateway,
    private readonly boards: WhiteboardsService,
  ) {}

  async tree(user: AuthenticatedUser, spaceId: string) {
    const { resolved } = await this.access.pageRolesInSpace(user, spaceId);

    const visibleIds = [...resolved.entries()]
      .filter(([, info]) => info.visible)
      .map(([id]) => id);

    if (visibleIds.length === 0) {
      return { success: true, data: [] };
    }

    const pages = await this.prisma.page.findMany({
      where: { spaceId, id: { in: visibleIds } },
      orderBy: [{ order: "asc" }, { createdAt: "desc" }],
      select: {
        id: true,
        title: true,
        kind: true,
        whiteboards: STANDALONE_BOARD,
        status: true,
        order: true,
        spaceId: true,
        parentId: true,
        authorId: true,
        restricted: true,
        createdAt: true,
        updatedAt: true,
        publishedAt: true,
        iconType: true,
        icon: true,
        emoji: true,
        author: { select: { id: true, firstName: true, lastName: true } },
        lastEditedBy: { select: { id: true, firstName: true, lastName: true } },
        _count: { select: { versions: true } },
      },
    });

    // Count only visible children so restricted subpages never leak via _count.children.
    const visibleChildCount = new Map<string, number>();
    for (const p of pages) {
      if (p.parentId) {
        visibleChildCount.set(
          p.parentId,
          (visibleChildCount.get(p.parentId) ?? 0) + 1,
        );
      }
    }

    // The tree is navigation only: bodies are fetched with the page.
    const data = pages.map((p) => {
      const info = resolved.get(p.id);
      return toPageDto({
        ...p,
        content: null,
        inheritedRestricted: info?.inheritedRestricted ?? false,
        myRole: info?.role ?? AccessRole.VIEWER,
        _count: {
          versions: p._count.versions,
          children: visibleChildCount.get(p.id) ?? 0,
        },
      });
    });
    return { success: true, data };
  }

  async get(user: AuthenticatedUser, pageId: string) {
    const {
      page: meta,
      role,
      spaceRole,
      inheritedFrom: initialInheritedFrom,
    } = await this.access.requirePage(user, pageId, "READ");
    const [page, inheritedFrom, visibleChildren, settings, org, commentCounts] =
      await Promise.all([
        this.prisma.page.findUniqueOrThrow({
          where: { id: pageId },
          include: {
            space: {
              select: { id: true, name: true, commentsEnabled: true },
            },
            author: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                avatarUrl: true,
              },
            },
            tags: { include: { tag: true } },
            whiteboards: STANDALONE_BOARD,
            _count: { select: { versions: true } },
          },
        }),
        spaceRole === AccessRole.MANAGER && meta.parentId !== null
          ? this.access.restrictedAncestors(meta.spaceId, pageId)
          : Promise.resolve(initialInheritedFrom),
        this.prisma.page.count({
          where: {
            AND: [
              await this.access.pageFilterForSpace(user, meta.spaceId),
              { parentId: pageId },
            ],
          },
        }),
        loadInstanceSettings(this.prisma),
        this.prisma.organization.findUniqueOrThrow({
          where: { id: user.orgId },
          select: { knowCommentsEnabled: true },
        }),
        Promise.all([
          this.prisma.pageComment.count({
            where: { pageId, parentId: null },
          }),
          this.prisma.pageComment.count({
            where: { pageId, parentId: null, resolvedAt: null },
          }),
        ]),
      ]);

    const commentsPolicy = resolveCommentsPolicy({
      instanceAllowed: settings.knowCommentsAllowed,
      orgEnabled: org.knowCommentsEnabled,
      spaceEnabled: page.space.commentsEnabled,
      pageEnabled: page.commentsEnabled,
      pageStatus: page.status,
    });
    const [totalComments, openComments] = commentsPolicy.featureEnabled
      ? commentCounts
      : [0, 0];

    return {
      success: true,
      data: {
        ...toPageDto({
          ...page,
          commentsPolicy,
          inheritedRestricted: inheritedFrom.length > 0,
          inheritedFrom,
          myRole: role,
          _count: {
            versions: page._count.versions,
            children: visibleChildren,
            comments: totalComments,
            openComments,
          },
        }),
        space: { ...page.space, myRole: spaceRole },
        author: page.author,
        tags: page.tags,
        _count: {
          versions: page._count.versions,
          children: visibleChildren,
          comments: totalComments,
          openComments,
        },
      },
    };
  }

  /**
   * Pages that reference `pageId` via a `pageMention` node, filtered by the caller's read access
   * (no restricted spaces without access, drafts/archived only where the caller edits).
   */
  async backlinks(user: AuthenticatedUser, pageId: string) {
    await this.access.requirePage(user, pageId, "READ");
    const pages = await this.prisma.page.findMany({
      where: {
        AND: [
          await this.access.pageFilter(user),
          { linkedPageIds: { has: pageId } },
          { id: { not: pageId } },
        ],
      },
      orderBy: { updatedAt: "desc" },
      take: 50,
      select: {
        id: true,
        title: true,
        status: true,
        iconType: true,
        icon: true,
        emoji: true,
        updatedAt: true,
        space: { select: { id: true, name: true } },
      },
    });

    return {
      success: true,
      data: pages.map((p) => ({
        id: p.id,
        title: p.title,
        status: p.status,
        iconType: p.iconType,
        icon: p.icon,
        emoji: p.emoji,
        spaceId: p.space.id,
        spaceName: p.space.name,
        updatedAt: p.updatedAt,
      })),
    };
  }

  async create(user: AuthenticatedUser, spaceId: string, dto: CreatePageDto) {
    const { orgId, id: userId } = user;
    await this.access.requireSpace(user, spaceId, "EDIT");

    const space = await this.prisma.space.findFirst({
      where: { id: spaceId, organizationId: orgId },
    });
    if (!space) throw new NotFoundException("Space not found");

    if (dto.parentId) {
      await this.assertEditableParent(user, spaceId, dto.parentId);
    }

    // Defaults are applied before validating, so a client that only sends
    // `title` is not rejected for a missing `icon`.
    const status = dto.status ?? PageStatus.PUBLISHED;
    const kind = dto.kind ?? PageKind.DOCUMENT;
    const iconType = dto.iconType ?? "LUCIDE";
    // Whiteboards get their own default glyph, so the tree, Contents and search tell them apart.
    const defaultIcon = kind === PageKind.WHITEBOARD ? "shapes" : "file-text";
    const resolvedIcon =
      iconType === "LUCIDE" ? (dto.icon ?? defaultIcon) : null;
    const resolvedEmoji = iconType === "EMOJI" ? (dto.emoji ?? null) : null;
    assertIconFields(iconType, resolvedIcon, resolvedEmoji);

    const content = kind === PageKind.DOCUMENT ? dto.content : undefined;
    if (content) {
      assertPageContent(content, orgId);
      // A new page owns no embedded board yet.
      if (!(await ownsWhiteboards(this.prisma, null, content)))
        throw foreignWhiteboard();
    }

    const title = dto.title?.trim() ?? "";
    const page = await this.prisma.page.create({
      data: {
        title,
        kind,
        // The board of a WHITEBOARD page is created with it, in the same statement.
        ...(kind === PageKind.WHITEBOARD
          ? {
              whiteboards: {
                create: { isStandalone: true, title, createdById: userId },
              },
            }
          : {}),
        ...(content
          ? {
              content: content as Prisma.InputJsonValue,
              searchText: extractText(content),
              linkedPageIds: [...collectPageMentionIds(content)],
            }
          : {}),
        status,
        spaceId,
        parentId: dto.parentId ?? null,
        authorId: userId,
        publishedAt: status === "PUBLISHED" ? new Date() : null,
        iconType,
        icon: iconType === "LUCIDE" ? resolvedIcon : defaultIcon,
        emoji: iconType === "EMOJI" ? resolvedEmoji : null,
      },
      include: { whiteboards: STANDALONE_BOARD },
    });

    // A draft keeps its first copy when it is published. Versions hold TipTap bodies: a whiteboard page has none.
    if (kind === PageKind.DOCUMENT && status === PageStatus.PUBLISHED)
      await this.versions.keepCopy(user, page);

    if (dto.tagIds && dto.tagIds.length > 0) {
      const tags = await this.prisma.tag.findMany({
        where: { id: { in: dto.tagIds }, organizationId: orgId },
      });
      if (tags.length !== dto.tagIds.length) {
        throw new BadRequestException("One or more tags not found");
      }

      await this.prisma.pageTag.createMany({
        data: dto.tagIds.map((tagId) => ({ pageId: page.id, tagId })),
      });
    }

    await audit(this.prisma, {
      action: "Page.CREATE",
      actorId: userId,
      organizationId: orgId,
      entityType: "Page",
      entityId: page.id,
      newValues: { title: page.title, status: page.status },
    });

    return { success: true, data: toPageDto(page) };
  }

  async update(user: AuthenticatedUser, pageId: string, dto: UpdatePageDto) {
    const { orgId, id: userId } = user;
    const page = await this.access.requireEditablePage(user, pageId);

    // Validate the merged result so a partial patch cannot contradict the current state.
    assertIconFields(
      dto.iconType ?? page.iconType,
      dto.icon === undefined ? page.icon : dto.icon,
      dto.emoji === undefined ? page.emoji : dto.emoji,
    );

    const data: Record<string, unknown> = {};
    if (dto.status !== undefined) {
      data.status = dto.status;
      if (dto.status === "PUBLISHED" && !page.publishedAt) {
        data.publishedAt = new Date();
      }
    }
    if (dto.iconType !== undefined) data.iconType = dto.iconType;
    if (dto.icon !== undefined) data.icon = dto.icon;
    if (dto.emoji !== undefined) data.emoji = dto.emoji;
    if (dto.commentsEnabled !== undefined)
      data.commentsEnabled = dto.commentsEnabled;

    // PATCH never creates a version: with autosave at 1500 ms that would flood
    // page_versions. Versions come from POST /pages/:id/versions.

    if (dto.tagIds !== undefined) {
      await this.prisma.pageTag.deleteMany({ where: { pageId } });

      const validTags = await this.prisma.tag.findMany({
        where: { id: { in: dto.tagIds }, organizationId: orgId },
      });

      if (validTags.length > 0) {
        await this.prisma.pageTag.createMany({
          data: validTags.map((tag) => ({ pageId, tagId: tag.id })),
        });
      }
    }

    const updated = await this.prisma.page.update({
      where: { id: pageId },
      data,
    });
    // A draft or archived page is no longer open to everyone who could read it.
    if (dto.status !== undefined) {
      await this.recheckPage(pageId);
      await bestEffort("comments ws evict page", () =>
        this.commentsGateway.evictPage(pageId),
      );
    }
    const versionSaved = await this.versionOnPublish(user, page, updated);

    await audit(this.prisma, {
      action: "Page.UPDATE",
      actorId: userId,
      organizationId: orgId,
      entityType: "Page",
      entityId: pageId,
      oldValues: {
        title: page.title,
        status: page.status,
        commentsEnabled: page.commentsEnabled,
      },
      newValues: {
        title: updated.title,
        status: updated.status,
        commentsEnabled: updated.commentsEnabled,
      },
    });

    return { success: true, data: toPageDto(updated), versionSaved };
  }

  /**
   * Moves a page under another page of the same space (or to the root) at a position among its new
   * siblings, and renumbers those siblings so the order is stable.
   */
  async move(user: AuthenticatedUser, pageId: string, dto: MovePageDto) {
    const page = await this.access.requireEditablePage(user, pageId);
    const parentId = dto.parentId === undefined ? page.parentId : dto.parentId;

    if (parentId) {
      await this.assertEditableParent(user, page.spaceId, parentId);
    } else if (parentId !== page.parentId) {
      await this.access.requireSpace(user, page.spaceId, "EDIT");
    }
    await this.assertNoCycle(pageId, parentId);

    const siblings = await this.prisma.page.findMany({
      where: { spaceId: page.spaceId, parentId, id: { not: pageId } },
      orderBy: [{ order: "asc" }, { createdAt: "desc" }],
      select: { id: true, updatedAt: true },
    });
    const ordered = insertAt(
      siblings.map((s) => s.id),
      pageId,
      dto.index,
    );
    // Moving is not an edit: each page keeps its own updatedAt (Prisma would stamp "now").
    const edited = new Map(siblings.map((s) => [s.id, s.updatedAt]));
    edited.set(pageId, page.updatedAt);
    await this.prisma.$transaction(
      ordered.map((id, order) =>
        this.prisma.page.update({
          where: { id },
          data: {
            order,
            updatedAt: edited.get(id),
            ...(id === pageId ? { parentId } : {}),
          },
        }),
      ),
    );

    if (parentId !== page.parentId) {
      // Moving across parents can change inherited restrictions for this page and its subtree.
      await Promise.all([
        bestEffort("collab recheck", () =>
          this.collab.recheck({ scope: "all" }),
        ),
        bestEffort("comments ws evict", () => this.commentsGateway.evictAll()),
      ]);
    }

    await audit(this.prisma, {
      action: "Page.UPDATE",
      actorId: user.id,
      organizationId: user.orgId,
      entityType: "Page",
      entityId: pageId,
      oldValues: { parentId: page.parentId },
      newValues: { parentId },
    });

    return { success: true };
  }

  async remove(user: AuthenticatedUser, pageId: string) {
    const { orgId, id: userId } = user;
    const page = await this.access.requireEditablePage(user, pageId);

    const children = await this.prisma.page.count({
      where: { parentId: pageId },
    });
    if (children > 0) {
      throw new BadRequestException(
        "Cannot delete a page that has child pages. Remove or reparent child pages first.",
      );
    }

    const documents = await this.prisma.document.findMany({
      where: { pageId },
      select: { id: true },
    });
    const boards = await this.prisma.whiteboard.findMany({
      where: { pageId },
      select: { id: true },
    });
    await this.prisma.page.delete({ where: { id: pageId } });
    await this.boards.removeBoards(
      orgId,
      boards.map((b) => b.id),
    );
    await this.media.deleteFolder(orgId, pageOwner(pageId));
    await this.media.deleteDocuments(
      orgId,
      documents.map((d) => d.id),
    );
    await bestEffort("collab close", () =>
      this.collab.close(pageDocumentName(pageId)),
    );

    await audit(this.prisma, {
      action: "Page.DELETE",
      actorId: userId,
      organizationId: orgId,
      entityType: "Page",
      entityId: pageId,
      oldValues: { title: page.title },
    });

    return { success: true };
  }

  async updateStatus(
    user: AuthenticatedUser,
    pageId: string,
    dto: UpdatePageStatusDto,
  ) {
    const { orgId, id: userId } = user;
    const page = await this.access.requireEditablePage(user, pageId);

    const data: Record<string, unknown> = { status: dto.status };
    if (dto.status === "PUBLISHED" && !page.publishedAt) {
      data.publishedAt = new Date();
    }

    const updated = await this.prisma.page.update({
      where: { id: pageId },
      data,
    });
    await this.recheckPage(pageId);
    const versionSaved = await this.versionOnPublish(user, page, updated);

    await audit(this.prisma, {
      action: "Page.UPDATE",
      actorId: userId,
      organizationId: orgId,
      entityType: "Page",
      entityId: pageId,
      oldValues: { status: page.status },
      newValues: { status: updated.status },
    });

    return { success: true, data: updated, versionSaved };
  }

  /** Publishing (from any other status) keeps a copy; true when the published text is in the history. */
  private versionOnPublish(
    user: AuthenticatedUser,
    before: { status: PageStatus },
    after: Page,
  ) {
    return after.kind === PageKind.DOCUMENT &&
      before.status !== PageStatus.PUBLISHED &&
      after.status === PageStatus.PUBLISHED
      ? this.versions.saveOnPublish(user, after)
      : Promise.resolve(false);
  }

  /** Collab matches a page scope by document id: a page with boards rechecks everything instead. */
  private async recheckPage(pageId: string) {
    const boards = await this.prisma.whiteboard.count({ where: { pageId } });
    return bestEffort("collab recheck", () =>
      this.collab.recheck(
        boards > 0 ? { scope: "all" } : { scope: "page", id: pageId },
      ),
    );
  }

  /**
   * Ensures `parentId` exists in `spaceId` and the caller may edit under it.
   * Missing, cross-space, or unreadable parents all return the same 400 so existence is never leaked.
   */
  private async assertEditableParent(
    user: AuthenticatedUser,
    spaceId: string,
    parentId: string,
  ): Promise<void> {
    try {
      const { page: parent } = await this.access.requirePage(
        user,
        parentId,
        "EDIT",
      );
      if (parent.spaceId !== spaceId) {
        throw new BadRequestException({
          code: "PAGE_PARENT_INVALID",
          message: "Parent page not found in this space",
        });
      }
    } catch (err) {
      if (err instanceof NotFoundException) {
        throw new BadRequestException({
          code: "PAGE_PARENT_INVALID",
          message: "Parent page not found in this space",
        });
      }
      throw err;
    }
  }

  /**
   * Rejects a `newParentId` that would make the page a descendant of itself, by
   * walking the parent chain upward. A pre-existing cycle ends the walk.
   */
  private async assertNoCycle(
    pageId: string,
    newParentId: string | null,
  ): Promise<void> {
    if (!newParentId) return;
    if (newParentId === pageId) {
      throw new BadRequestException({
        code: "PAGE_PARENT_INVALID",
        message: "A page cannot be its own parent",
      });
    }
    let cursor: string | null = newParentId;
    const seen = new Set<string>();
    while (cursor) {
      if (cursor === pageId) {
        throw new BadRequestException({
          code: "PAGE_PARENT_INVALID",
          message: "Cannot reparent: would create a cycle",
        });
      }
      if (seen.has(cursor)) break;
      seen.add(cursor);
      const parent: { parentId: string | null } | null =
        await this.prisma.page.findUnique({
          where: { id: cursor },
          select: { parentId: true },
        });
      cursor = parent?.parentId ?? null;
    }
  }
}
