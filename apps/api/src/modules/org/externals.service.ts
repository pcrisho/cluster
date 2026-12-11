import { Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { audit } from "../../common/audit.helper";
import type { ActorContext } from "../../common/decorators";
import { PrismaService } from "../../prisma/prisma.service";
import { SessionService } from "../auth/session.service";

const PAGE_SIZE = 20;

/**
 * External learners of the caller's organization (docs/specs/grow/public-courses E10). Enrolment counts are
 * not here: org is core and reads no GROW table; their progress is in the GROW report (audience=externals).
 */
@Injectable()
export class ExternalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
  ) {}

  async list(orgId: string, query: { q?: string; page?: number }) {
    const terms = (query.q ?? "").trim().split(/\s+/).filter(Boolean);
    const where: Prisma.UserWhereInput = {
      organizationId: orgId,
      learnerAccountId: { not: null },
      // The internal `.invalid` address is never searched or shown: the real one is externalEmail.
      AND: terms.map((term) => ({
        OR: (["firstName", "lastName", "externalEmail"] as const).map(
          (field) => ({
            [field]: { contains: term, mode: "insensitive" as const },
          }),
        ),
      })),
    };
    const page = query.page ?? 1;
    const [total, rows] = await this.prisma.$transaction(async (tx) =>
      Promise.all([
        tx.user.count({ where }),
        tx.user.findMany({
          where,
          select: {
            id: true,
            firstName: true,
            lastName: true,
            externalEmail: true,
            createdAt: true,
            isActive: true,
          },
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          skip: (page - 1) * PAGE_SIZE,
          take: PAGE_SIZE,
        }),
      ]),
    );
    return {
      items: rows.map((u) => ({
        id: u.id,
        name: `${u.firstName} ${u.lastName}`,
        email: u.externalEmail,
        createdAt: u.createdAt,
        active: u.isActive,
      })),
      total,
      page,
      pageSize: PAGE_SIZE,
    };
  }

  /**
   * Removes the external from this organization only: the member row is deactivated (progress and certificates
   * stay for compliance) and its sessions end. The account and its other organizations are untouched; the person
   * cannot rejoin (EXTERNAL_REMOVED). Audited like any deactivation, as User.UPDATE of isActive.
   */
  async remove(orgId: string, userId: string, actor: ActorContext) {
    const member = await this.prisma.user.findFirst({
      where: {
        id: userId,
        organizationId: orgId,
        learnerAccountId: { not: null },
      },
      select: { isActive: true },
    });
    if (!member)
      throw new NotFoundException({
        code: "EXTERNAL_NOT_FOUND",
        message: "External learner not found",
      });
    if (member.isActive)
      await this.prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: userId },
          data: { isActive: false },
        });
        await audit(tx, {
          action: "User.UPDATE",
          actorId: actor.userId,
          organizationId: orgId,
          entityType: "User",
          entityId: userId,
          oldValues: { isActive: true },
          newValues: { isActive: false },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        });
      });
    await this.sessions.revokeAll(userId, "DEACTIVATED");
  }
}
