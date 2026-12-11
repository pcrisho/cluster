import { Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { audit } from "../../common/audit.helper";
import type { ActorContext } from "../../common/decorators";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { SessionService } from "../auth/session.service";

const PAGE_SIZE = 20;

const ACCOUNT_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  createdAt: true,
  blockedAt: true,
  members: {
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      isActive: true,
      organization: { select: { id: true, name: true } },
      authSessions: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { createdAt: true },
      },
    },
  },
} satisfies Prisma.LearnerAccountSelect;

type Account = Prisma.LearnerAccountGetPayload<{
  select: typeof ACCOUNT_SELECT;
}>;

function learnerDto({ members, ...account }: Account) {
  const signIns = members.flatMap((m) =>
    m.authSessions.map((s) => s.createdAt.getTime()),
  );
  return {
    ...account,
    lastSignInAt: signIns.length ? new Date(Math.max(...signIns)) : null,
    organizations: members.map((m) => ({
      id: m.organization.id,
      name: m.organization.name,
      active: m.isActive,
    })),
  };
}

const notFound = () =>
  new NotFoundException({
    code: "LEARNER_NOT_FOUND",
    message: "Learner account not found",
  });

/**
 * Learner accounts for the superadmin (docs/specs/grow/public-courses E10): instance level, across
 * organizations, hence the system client. Delete waits for issue #50.
 */
@Injectable()
export class InstanceLearnersService {
  constructor(
    private readonly prisma: SystemPrismaService,
    private readonly sessions: SessionService,
  ) {}

  async list(query: { q?: string; page?: number }) {
    const terms = (query.q ?? "").trim().split(/\s+/).filter(Boolean);
    // Every word must appear in the name or the e-mail, as in the member list.
    const where: Prisma.LearnerAccountWhereInput = {
      AND: terms.map((term) => ({
        OR: (["email", "firstName", "lastName"] as const).map((field) => ({
          [field]: { contains: term, mode: "insensitive" as const },
        })),
      })),
    };
    const page = query.page ?? 1;
    const [total, accounts] = await Promise.all([
      this.prisma.learnerAccount.count({ where }),
      this.prisma.learnerAccount.findMany({
        where,
        select: ACCOUNT_SELECT,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
    ]);
    return {
      items: accounts.map(learnerDto),
      total,
      page,
      pageSize: PAGE_SIZE,
    };
  }

  /** Blocking ends every session of every member row; sign-in and every request then answer ACCOUNT_INACTIVE. */
  async setBlocked(id: string, blocked: boolean, actor: ActorContext) {
    const before = await this.prisma.learnerAccount.findUnique({
      where: { id },
      select: { blockedAt: true, members: { select: { id: true } } },
    });
    if (!before) throw notFound();
    if (!!before.blockedAt !== blocked) {
      const blockedAt = blocked ? new Date() : null;
      await this.prisma.$transaction(async (tx) => {
        await tx.learnerAccount.update({ where: { id }, data: { blockedAt } });
        await audit(tx, {
          action: blocked ? "LearnerAccount.BLOCK" : "LearnerAccount.UNBLOCK",
          actorId: actor.userId,
          organizationId: null,
          entityType: "LearnerAccount",
          entityId: id,
          oldValues: { blockedAt: before.blockedAt },
          newValues: { blockedAt },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        });
      });
    }
    // Also on a repeated block: a session started in a race with the first one ends too.
    if (blocked)
      for (const member of before.members)
        await this.sessions.revokeAll(member.id, "DEACTIVATED");
    return learnerDto(
      await this.prisma.learnerAccount.findUniqueOrThrow({
        where: { id },
        select: ACCOUNT_SELECT,
      }),
    );
  }
}
