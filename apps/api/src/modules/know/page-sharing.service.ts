import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { audit } from "../../common/audit.helper";
import { bestEffort } from "../../common/best-effort";
import type { ActorContext, AuthenticatedUser } from "../../common/decorators";
import { PrismaService } from "../../prisma/prisma.service";
import { CollabClient } from "../collab/collab.client";
import { principalOf, PrincipalType } from "../org/principal";
import type { PartitionScope } from "../org/partition";
import { PrincipalService } from "../org/principal.service";
import { AddPageAccessDto } from "./dto/page-access.dto";
import { KnowCommentsGateway } from "./know-comments.gateway";
import type { PageAccessRole } from "./page-access";
import { entryInScope } from "./space-sharing-scope";
import { SpaceAccessService } from "./space-access.service";

// The profile node and position node decide the partition of an entry (node-partitions rule 7); they are not returned.
const ENTRY_INCLUDE = {
  user: {
    select: {
      firstName: true,
      lastName: true,
      email: true,
      profile: { select: { orgNodeId: true } },
    },
  },
  orgNode: { select: { name: true, parentId: true } },
  position: { select: { name: true, orgNodeId: true } },
} satisfies Prisma.PageAccessInclude;

type EntryRow = Prisma.PageAccessGetPayload<{ include: typeof ENTRY_INCLUDE }>;

function toEntry(row: EntryRow) {
  return { id: row.id, role: row.role, principal: principalOf(row) };
}

/** Space managers (and org ADMIN) configure per-page restrictions and narrowing entries. */
@Injectable()
export class PageSharingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SpaceAccessService,
    private readonly collab: CollabClient,
    private readonly principals: PrincipalService,
    private readonly commentsGateway: KnowCommentsGateway,
  ) {}

  /** Restricting a page affects the page and its whole subtree: recheck every open collab connection and comment room. */
  private async recheck() {
    await Promise.all([
      bestEffort("collab recheck", () => this.collab.recheck({ scope: "all" })),
      bestEffort("comments ws evict", () => this.commentsGateway.evictAll()),
    ]);
  }

  /** Entries outside the caller's partition scope are omitted and counted in `hiddenCount`. */
  async list(user: AuthenticatedUser, pageId: string, scope: PartitionScope) {
    const { page } = await this.access.requirePage(user, pageId, "MANAGE");
    const [space, inheritedFrom, rows] = await Promise.all([
      this.prisma.space.findUniqueOrThrow({
        where: { id: page.spaceId },
        select: { restricted: true },
      }),
      page.parentId !== null
        ? this.access.restrictedAncestors(page.spaceId, pageId)
        : Promise.resolve([]),
      this.prisma.pageAccess.findMany({
        where: { pageId },
        include: ENTRY_INCLUDE,
        orderBy: { createdAt: "asc" },
      }),
    ]);
    const shown = rows.filter((row) => entryInScope(scope, row));
    return {
      restricted: page.restricted,
      inheritedFrom,
      spaceRestricted: space.restricted,
      entries: shown.map(toEntry),
      hiddenCount: rows.length - shown.length,
    };
  }

  /** Toggles whether the page narrows access beyond its parent/space. */
  async setRestricted(
    user: AuthenticatedUser,
    actor: ActorContext,
    pageId: string,
    restricted: boolean,
    scope: PartitionScope,
  ) {
    const { page } = await this.access.requirePage(user, pageId, "MANAGE");
    if (page.restricted !== restricted) {
      await this.prisma.$transaction(async (tx) => {
        await tx.page.update({ where: { id: pageId }, data: { restricted } });
        await audit(tx, {
          action: "Page.UPDATE",
          actorId: actor.userId,
          organizationId: actor.orgId,
          entityType: "Page",
          entityId: pageId,
          oldValues: { restricted: page.restricted },
          newValues: { restricted },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        });
      });
      await this.recheck();
    }
    return this.list(user, pageId, scope);
  }

  /** Adds the principal, or updates its role when it already has an entry on this page. */
  async set(
    user: AuthenticatedUser,
    actor: ActorContext,
    pageId: string,
    dto: AddPageAccessDto,
    scope: PartitionScope,
  ) {
    await this.access.requirePage(user, pageId, "MANAGE");
    await this.principals.assertActive(
      user.orgId,
      dto.principalType,
      dto.principalId,
      scope,
    );

    const id = dto.principalId;
    const create = (field: "userId" | "orgNodeId" | "positionId") => ({
      pageId,
      role: dto.role,
      [field]: id,
      createdById: user.id,
    });
    const row = await this.prisma.$transaction(async (tx) => {
      const saved =
        dto.principalType === PrincipalType.USER
          ? await tx.pageAccess.upsert({
              where: { pageId_userId: { pageId, userId: id } },
              create: create("userId"),
              update: { role: dto.role },
              include: ENTRY_INCLUDE,
            })
          : dto.principalType === PrincipalType.ORG_NODE
            ? await tx.pageAccess.upsert({
                where: { pageId_orgNodeId: { pageId, orgNodeId: id } },
                create: create("orgNodeId"),
                update: { role: dto.role },
                include: ENTRY_INCLUDE,
              })
            : await tx.pageAccess.upsert({
                where: { pageId_positionId: { pageId, positionId: id } },
                create: create("positionId"),
                update: { role: dto.role },
                include: ENTRY_INCLUDE,
              });
      await this.audit(tx, actor, "PageAccess.SET", saved.id, {
        pageId,
        principalType: dto.principalType,
        principalId: id,
        role: dto.role,
      });
      return saved;
    });
    await this.recheck();
    return toEntry(row);
  }

  async setRole(
    user: AuthenticatedUser,
    actor: ActorContext,
    pageId: string,
    entryId: string,
    role: PageAccessRole,
    scope: PartitionScope,
  ) {
    await this.access.requirePage(user, pageId, "MANAGE");
    await this.assertEntry(pageId, entryId, scope);
    const row = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.pageAccess.update({
        where: { id: entryId },
        data: { role },
        include: ENTRY_INCLUDE,
      });
      await this.audit(tx, actor, "PageAccess.SET", entryId, { pageId, role });
      return saved;
    });
    await this.recheck();
    return toEntry(row);
  }

  async remove(
    user: AuthenticatedUser,
    actor: ActorContext,
    pageId: string,
    entryId: string,
    scope: PartitionScope,
  ) {
    await this.access.requirePage(user, pageId, "MANAGE");
    await this.assertEntry(pageId, entryId, scope);
    await this.prisma.$transaction(async (tx) => {
      await tx.pageAccess.delete({ where: { id: entryId } });
      await this.audit(tx, actor, "PageAccess.REMOVE", entryId, { pageId });
    });
    await this.recheck();
  }

  /** An entry of this page that the caller may see; one outside their partition scope looks missing. */
  private async assertEntry(
    pageId: string,
    entryId: string,
    scope: PartitionScope,
  ) {
    const entry = await this.prisma.pageAccess.findFirst({
      where: { id: entryId, pageId },
      include: ENTRY_INCLUDE,
    });
    if (!entry || !entryInScope(scope, entry))
      throw new NotFoundException("Access entry not found");
  }

  private audit(
    tx: Prisma.TransactionClient,
    actor: ActorContext,
    action: "PageAccess.SET" | "PageAccess.REMOVE",
    entityId: string,
    values: Record<string, unknown>,
  ) {
    return audit(tx, {
      action,
      actorId: actor.userId,
      organizationId: actor.orgId,
      entityType: "PageAccess",
      entityId,
      newValues: values,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
  }
}
