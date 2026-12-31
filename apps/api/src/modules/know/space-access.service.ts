import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AccessRole, PageStatus, Prisma, UserRole } from "@prisma/client";
import type { AuthenticatedUser } from "../../common/decorators";
import { PrismaService } from "../../prisma/prisma.service";
import { principalWhere } from "../org/principal";
import { PrincipalService } from "../org/principal.service";
import type { MediaOwner } from "./media-owner";
import {
  isPageVisible,
  resolvePageRole,
  resolveSpacePageRoles,
  type ResolvedPageAccess,
  type RestrictedAncestor,
} from "./page-access";
import { allows, spaceRole, spaceRoles, type Need } from "./space-access";

type AncestorRow = {
  id: string;
  parentId: string | null;
  restricted: boolean;
  title: string;
  depth: number;
};

/** An agent's connection may be limited to some spaces; the rest look missing, for an ADMIN's too. */
const reaches = (user: AuthenticatedUser, spaceId: string) =>
  user.agent?.spaceIds?.includes(spaceId) ?? true;

/** The one place that decides who can see and change what in KNOW. Unreadable spaces and pages look missing (404). */
@Injectable()
export class SpaceAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly principals: PrincipalService,
  ) {}

  /** The user's role in the space, or null if it is in another organization or hidden from them. */
  async roleIn(
    user: AuthenticatedUser,
    spaceId: string,
  ): Promise<AccessRole | null> {
    if (!reaches(user, spaceId)) return null;
    const space = await this.prisma.space.findFirst({
      where: { id: spaceId, organizationId: user.orgId },
      select: { restricted: true },
    });
    if (!space) return null;
    const isAdmin = user.role === UserRole.ADMIN;
    return spaceRole({
      isAdmin,
      restricted: space.restricted,
      matchedRoles: isAdmin ? [] : await this.matchedRoles(user, spaceId),
    });
  }

  async requireSpace(
    user: AuthenticatedUser,
    spaceId: string,
    need: Need,
  ): Promise<AccessRole> {
    return this.check(
      await this.roleIn(user, spaceId),
      need,
      "Space not found",
    );
  }

  /**
   * A page of the user's organization they may use at this level. Restricted pages (and their subtrees)
   * narrow access strictly from the space role; drafts and archived pages are invisible to anyone whose
   * effective role on that page cannot edit it.
   */
  async requirePage(user: AuthenticatedUser, pageId: string, need: Need) {
    const page = await this.prisma.page.findFirst({
      where: { id: pageId, space: { organizationId: user.orgId } },
      select: {
        id: true,
        spaceId: true,
        parentId: true,
        status: true,
        restricted: true,
      },
    });
    if (!page) throw new NotFoundException("Page not found");
    const sRole = await this.roleIn(user, page.spaceId);
    if (sRole === null) throw new NotFoundException("Page not found");

    let effectiveRole: AccessRole | null = sRole;
    let inheritedFrom: RestrictedAncestor[] = [];

    if (
      sRole !== AccessRole.MANAGER &&
      (page.restricted || page.parentId !== null)
    ) {
      const chain = await this.ancestorChain(page.spaceId, page.id);
      inheritedFrom = chain
        .slice(0, -1)
        .filter((n) => n.restricted)
        .map((n) => ({ id: n.id, title: n.title }));
      const restrictedIds = chain.filter((n) => n.restricted).map((n) => n.id);
      if (restrictedIds.length > 0) {
        const matched = await this.matchedPageRoles(user, restrictedIds);
        effectiveRole = resolvePageRole({
          spaceRole: sRole,
          chain: chain.map((n) => ({
            restricted: n.restricted,
            matchedRoles: matched.get(n.id) ?? [],
          })),
        });
      }
    }

    if (!isPageVisible(effectiveRole, page.status)) {
      throw new NotFoundException("Page not found");
    }
    return {
      page,
      role: this.check(effectiveRole, need, "Page not found"),
      spaceRole: sRole,
      inheritedFrom,
    };
  }

  /** Strict ancestors of `pageId` that have `restricted = true`, ordered root -> nearest parent. */
  async restrictedAncestors(
    spaceId: string,
    pageId: string,
  ): Promise<RestrictedAncestor[]> {
    const chain = await this.ancestorChain(spaceId, pageId);
    return chain
      .slice(0, -1)
      .filter((n) => n.restricted)
      .map((n) => ({ id: n.id, title: n.title }));
  }

  /**
   * Access to what a file belongs to: reading follows READ; writing needs EDIT on a page and
   * MANAGE on a space (the same as changing its body or its description).
   */
  async requireOwner(
    user: AuthenticatedUser,
    owner: MediaOwner,
    need: "READ" | "WRITE",
  ): Promise<void> {
    if (owner.kind === "page")
      await this.requirePage(user, owner.id, need === "READ" ? "READ" : "EDIT");
    else
      await this.requireSpace(
        user,
        owner.id,
        need === "READ" ? "READ" : "MANAGE",
      );
  }

  /** Whether `requireOwner(user, owner, "WRITE")` lets them through, for what the web offers. */
  async canWriteOwner(
    user: AuthenticatedUser,
    owner: MediaOwner,
  ): Promise<boolean> {
    try {
      await this.requireOwner(user, owner, "WRITE");
      return true;
    } catch (err) {
      if (err instanceof ForbiddenException || err instanceof NotFoundException)
        return false;
      throw err;
    }
  }

  /** The full row of a page the user may edit. */
  async requireEditablePage(user: AuthenticatedUser, pageId: string) {
    await this.requirePage(user, pageId, "EDIT");
    return this.prisma.page.findUniqueOrThrow({ where: { id: pageId } });
  }

  /**
   * Resolves effective role, visibility and restriction inheritance for every page in one space.
   * Requires READ access on the space.
   */
  async pageRolesInSpace(
    user: AuthenticatedUser,
    spaceId: string,
  ): Promise<{
    spaceRole: AccessRole;
    resolved: Map<string, ResolvedPageAccess>;
  }> {
    const sRole = await this.requireSpace(user, spaceId, "READ");
    const pages = await this.prisma.page.findMany({
      where: { spaceId },
      select: {
        id: true,
        parentId: true,
        restricted: true,
        status: true,
        title: true,
      },
    });
    const restrictedIds = pages.filter((p) => p.restricted).map((p) => p.id);
    const matched =
      sRole !== AccessRole.MANAGER && restrictedIds.length > 0
        ? await this.matchedPageRoles(user, restrictedIds)
        : new Map<string, AccessRole[]>();
    return {
      spaceRole: sRole,
      resolved: resolveSpacePageRoles({
        spaceRole: sRole,
        pages,
        matchedByPageId: matched,
      }),
    };
  }

  /** Prisma filter for pages readable by `user` inside a single space (used by `listSpaceFiles`). */
  async pageFilterForSpace(
    user: AuthenticatedUser,
    spaceId: string,
  ): Promise<Prisma.PageWhereInput> {
    const sRole = await this.requireSpace(user, spaceId, "READ");
    if (sRole === AccessRole.MANAGER) return { spaceId };

    const hasRestricted = await this.prisma.page.findFirst({
      where: { spaceId, restricted: true },
      select: { id: true },
    });
    if (!hasRestricted) {
      return allows(sRole, "EDIT")
        ? { spaceId }
        : { spaceId, status: PageStatus.PUBLISHED };
    }

    const { resolved } = await this.pageRolesInSpace(user, spaceId);
    return this.compactSpaceClause(spaceId, resolved);
  }

  /**
   * The user's role in every space they can read (ADMIN: all of the organization's spaces),
   * so lists can be filtered and annotated with `myRole` in one go.
   */
  async rolesInOrg(user: AuthenticatedUser): Promise<Map<string, AccessRole>> {
    const roles = await this.personRolesInOrg(user);
    return new Map([...roles].filter(([id]) => reaches(user, id)));
  }

  private async personRolesInOrg(
    user: AuthenticatedUser,
  ): Promise<Map<string, AccessRole>> {
    if (user.role === UserRole.ADMIN) {
      const all = await this.prisma.space.findMany({
        where: { organizationId: user.orgId },
        select: { id: true },
      });
      return new Map(all.map((s) => [s.id, "MANAGER" as AccessRole]));
    }
    const ctx = await this.principals.contextFor(user.id, user.orgId);
    const [open, entries] = await Promise.all([
      this.prisma.space.findMany({
        where: { organizationId: user.orgId, restricted: false },
        select: { id: true },
      }),
      this.prisma.spaceAccess.findMany({
        where: {
          space: { organizationId: user.orgId },
          ...principalWhere(ctx),
        },
        select: { spaceId: true, role: true },
      }),
    ]);
    return spaceRoles(
      open.map((s) => s.id),
      entries,
    );
  }

  /** True for ADMIN and for anyone who is editor or manager of at least one space. */
  async canEditAnywhere(user: AuthenticatedUser): Promise<boolean> {
    if (user.role === UserRole.ADMIN) return true;
    const roles = await this.rolesInOrg(user);
    return [...roles.values()].some((r) => allows(r, "EDIT"));
  }

  /** Filter for page lists (search, mentions, resolve, backlinks): accounts for space roles, page restrictions and draft/archived visibility. */
  async pageFilter(user: AuthenticatedUser): Promise<Prisma.PageWhereInput> {
    const inOrg: Prisma.PageWhereInput = {
      space: { organizationId: user.orgId },
    };
    if (user.role === UserRole.ADMIN)
      return user.agent?.spaceIds
        ? { AND: [inOrg, { spaceId: { in: user.agent.spaceIds } }] }
        : inOrg;

    const roles = await this.rolesInOrg(user);
    if (roles.size === 0) return { id: { in: [] } };

    const managedSpaceIds: string[] = [];
    const nonManagedSpaceIds: string[] = [];
    for (const [id, role] of roles) {
      if (role === AccessRole.MANAGER) managedSpaceIds.push(id);
      else nonManagedSpaceIds.push(id);
    }

    const clauses: Prisma.PageWhereInput[] = [];
    if (managedSpaceIds.length > 0) {
      clauses.push({ spaceId: { in: managedSpaceIds } });
    }

    if (nonManagedSpaceIds.length > 0) {
      const withRestrictions = await this.prisma.page.findMany({
        where: { spaceId: { in: nonManagedSpaceIds }, restricted: true },
        select: { spaceId: true },
        distinct: ["spaceId"],
      });
      const restrictedSpaceSet = new Set(
        withRestrictions.map((r) => r.spaceId),
      );

      const editableOpen: string[] = [];
      const readableOpen: string[] = [];
      const restrictedSpaces: string[] = [];
      for (const id of nonManagedSpaceIds) {
        if (restrictedSpaceSet.has(id)) {
          restrictedSpaces.push(id);
        } else if (allows(roles.get(id) ?? null, "EDIT")) {
          editableOpen.push(id);
        } else {
          readableOpen.push(id);
        }
      }

      if (editableOpen.length > 0)
        clauses.push({ spaceId: { in: editableOpen } });
      if (readableOpen.length > 0)
        clauses.push({
          spaceId: { in: readableOpen },
          status: PageStatus.PUBLISHED,
        });

      if (restrictedSpaces.length > 0) {
        const ctx = await this.principals.contextFor(user.id, user.orgId);
        const [pages, entries] = await Promise.all([
          this.prisma.page.findMany({
            where: { spaceId: { in: restrictedSpaces } },
            select: {
              id: true,
              spaceId: true,
              parentId: true,
              restricted: true,
              status: true,
            },
          }),
          this.prisma.pageAccess.findMany({
            where: {
              page: { spaceId: { in: restrictedSpaces } },
              ...principalWhere(ctx),
            },
            select: { pageId: true, role: true },
          }),
        ]);
        const matched = this.groupPageRoles(entries);
        const bySpace = new Map<string, typeof pages>();
        for (const p of pages) {
          const list = bySpace.get(p.spaceId);
          if (list) list.push(p);
          else bySpace.set(p.spaceId, [p]);
        }
        for (const spaceId of restrictedSpaces) {
          const resolved = resolveSpacePageRoles({
            spaceRole: roles.get(spaceId) ?? null,
            pages: bySpace.get(spaceId) ?? [],
            matchedByPageId: matched,
          });
          clauses.push(this.compactSpaceClause(spaceId, resolved));
        }
      }
    }

    if (clauses.length === 0) return { id: { in: [] } };
    return { AND: [inOrg, { OR: clauses }] };
  }

  private compactSpaceClause(
    spaceId: string,
    resolved: Map<string, ResolvedPageAccess>,
  ): Prisma.PageWhereInput {
    const visible: string[] = [];
    const blocked: string[] = [];
    for (const [id, info] of resolved) {
      if (info.visible) visible.push(id);
      else blocked.push(id);
    }
    if (blocked.length === 0) return { spaceId };
    if (visible.length === 0) return { id: { in: [] } };
    return blocked.length <= visible.length
      ? { spaceId, id: { notIn: blocked } }
      : { spaceId, id: { in: visible } };
  }

  private check(
    role: AccessRole | null,
    need: Need,
    missing: string,
  ): AccessRole {
    if (role === null) throw new NotFoundException(missing);
    if (!allows(role, need))
      throw new ForbiddenException(
        "You do not have permission to perform this action",
      );
    return role;
  }

  private async matchedRoles(
    user: AuthenticatedUser,
    spaceId: string,
  ): Promise<AccessRole[]> {
    const ctx = await this.principals.contextFor(user.id, user.orgId);
    const rows = await this.prisma.spaceAccess.findMany({
      where: { spaceId, ...principalWhere(ctx) },
      select: { role: true },
    });
    return rows.map((r) => r.role);
  }

  private async matchedPageRoles(
    user: AuthenticatedUser,
    pageIds: string[],
  ): Promise<Map<string, AccessRole[]>> {
    const ctx = await this.principals.contextFor(user.id, user.orgId);
    const rows = await this.prisma.pageAccess.findMany({
      where: { pageId: { in: pageIds }, ...principalWhere(ctx) },
      select: { pageId: true, role: true },
    });
    return this.groupPageRoles(rows);
  }

  private groupPageRoles(
    rows: { pageId: string; role: AccessRole }[],
  ): Map<string, AccessRole[]> {
    const map = new Map<string, AccessRole[]>();
    for (const r of rows) {
      const list = map.get(r.pageId);
      if (list) list.push(r.role);
      else map.set(r.pageId, [r.role]);
    }
    return map;
  }

  /** Walks from `pageId` up to the root in one round-trip, ordered root -> page, with cycle and depth guards. */
  private ancestorChain(
    spaceId: string,
    pageId: string,
  ): Promise<AncestorRow[]> {
    return this.prisma.$queryRaw<AncestorRow[]>`
      WITH RECURSIVE chain AS (
        SELECT "id", "parentId", "restricted", "title", 0 AS depth, ARRAY["id"] AS path
        FROM "pages"
        WHERE "id" = ${pageId} AND "spaceId" = ${spaceId}
        UNION ALL
        SELECT p."id", p."parentId", p."restricted", p."title", c.depth + 1, c.path || p."id"
        FROM "pages" p
        JOIN chain c ON p."id" = c."parentId"
        WHERE p."spaceId" = ${spaceId} AND NOT (p."id" = ANY(c.path)) AND c.depth < 200
      )
      SELECT "id", "parentId", "restricted", "title", depth
      FROM chain
      ORDER BY depth DESC
    `;
  }
}
