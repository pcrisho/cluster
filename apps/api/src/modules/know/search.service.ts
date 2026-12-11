import { Injectable } from "@nestjs/common";
import { PageStatus, type Prisma } from "@prisma/client";
import type { AuthenticatedUser } from "../../common/decorators";
import { PrismaService } from "../../prisma/prisma.service";
import { SpaceAccessService } from "./space-access.service";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SpaceAccessService,
  ) {}

  /**
   * Title lookup behind the editor's `@mention` picker, newest activity first.
   * An empty `q` returns the most recently updated pages. Only pages the user
   * may read are returned; `archived` lets the UI badge archived pages.
   */
  async forMentions(
    user: AuthenticatedUser,
    q: string,
    spaceId: string | undefined,
    limit: number,
    publishedOnly = false,
  ) {
    const text = q.trim();
    const where: Prisma.PageWhereInput = {
      AND: [
        await this.access.pageFilter(user),
        ...(publishedOnly ? [{ status: PageStatus.PUBLISHED }] : []),
        ...(spaceId ? [{ spaceId }] : []),
        ...(text
          ? [{ title: { contains: text, mode: "insensitive" as const } }]
          : []),
      ],
    };

    const pages = await this.prisma.page.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take: limit,
      select: {
        id: true,
        title: true,
        kind: true,
        status: true,
        iconType: true,
        icon: true,
        emoji: true,
        updatedAt: true,
        space: { select: { id: true, name: true } },
      },
    });

    return pages.map((p) => ({
      id: p.id,
      title: p.title || "(untitled)",
      kind: p.kind,
      spaceId: p.space.id,
      spaceName: p.space.name,
      iconType: p.iconType,
      icon: p.icon,
      emoji: p.emoji,
      updatedAt: p.updatedAt,
      archived: p.status === "ARCHIVED",
    }));
  }

  /**
   * Batch-resolves live metadata (title, icon, space, status) for inline `pageMention` chips.
   * Only returns pages the caller may read (inaccessible or deleted IDs are omitted).
   */
  async resolvePages(user: AuthenticatedUser, ids: string[]) {
    const unique = [...new Set(ids.filter((id) => UUID_RE.test(id)))].slice(
      0,
      50,
    );
    if (unique.length === 0) return [];

    const pages = await this.prisma.page.findMany({
      where: {
        AND: [await this.access.pageFilter(user), { id: { in: unique } }],
      },
      select: {
        id: true,
        title: true,
        status: true,
        iconType: true,
        icon: true,
        emoji: true,
        space: { select: { id: true, name: true } },
      },
    });

    return pages.map((p) => ({
      id: p.id,
      title: p.title,
      status: p.status,
      iconType: p.iconType,
      icon: p.icon,
      emoji: p.emoji,
      spaceId: p.space.id,
      spaceName: p.space.name,
      archived: p.status === "ARCHIVED",
    }));
  }

  /**
   * Files whose name matches, from pages and spaces the user may read (the same rules as pages:
   * no restricted space without access, drafts only for editors), with where they are.
   */
  async files(user: AuthenticatedUser, query: string, spaceId?: string) {
    const readable = [...(await this.access.rolesInOrg(user)).keys()];
    const docs = await this.prisma.document.findMany({
      where: {
        AND: [
          { name: { contains: query.trim(), mode: "insensitive" } },
          {
            OR: [
              { page: await this.access.pageFilter(user) },
              { spaceId: { in: readable } },
            ],
          },
          ...(spaceId ? [{ OR: [{ spaceId }, { page: { spaceId } }] }] : []),
        ],
      },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: {
        id: true,
        name: true,
        updatedAt: true,
        currentVersion: { select: { id: true, mimetype: true, size: true } },
        page: {
          select: {
            id: true,
            title: true,
            space: { select: { id: true, name: true } },
          },
        },
        space: { select: { id: true, name: true } },
      },
    });

    return {
      success: true,
      data: docs.map((d) => {
        const space = d.page?.space ?? d.space!;
        return {
          id: d.id,
          name: d.name,
          mimetype: d.currentVersion?.mimetype ?? "application/octet-stream",
          size: d.currentVersion?.size ?? 0,
          versionId: d.currentVersion?.id ?? "",
          updatedAt: d.updatedAt,
          pageId: d.page?.id ?? null,
          pageTitle: d.page ? d.page.title || "(untitled)" : null,
          spaceId: space.id,
          spaceName: space.name,
        };
      }),
    };
  }

  /** Full-text search over titles and page bodies. */
  async pages(user: AuthenticatedUser, query: string, spaceId?: string) {
    const text = query.trim();
    const where: Prisma.PageWhereInput = {
      AND: [
        await this.access.pageFilter(user),
        ...(spaceId ? [{ spaceId }] : []),
        {
          OR: [
            { title: { contains: text, mode: "insensitive" } },
            { searchText: { contains: text, mode: "insensitive" } },
          ],
        },
      ],
    };

    const pages = await this.prisma.page.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take: 50,
      select: {
        id: true,
        title: true,
        kind: true,
        status: true,
        updatedAt: true,
        space: { select: { id: true, name: true } },
        author: { select: { id: true, firstName: true, lastName: true } },
        _count: { select: { versions: true } },
      },
    });

    return { success: true, data: pages };
  }
}
