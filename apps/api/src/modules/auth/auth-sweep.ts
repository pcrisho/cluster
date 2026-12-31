import type { PrismaClient } from "@prisma/client";
import { LOCKOUT } from "./lockout";

const DAY_MS = 24 * 60 * 60_000;
export const DEFAULT_EVENTS_RETENTION_DAYS = 365;
/** An unconfirmed learner sign-up goes after this long: the invitation link lasts 7 days. */
const UNCONFIRMED_LEARNER_DAYS = 7;

export type SweepCounts = Record<
  | "agents"
  | "oauthClients"
  | "sessions"
  | "challenges"
  | "links"
  | "throttle"
  | "events"
  | "learners",
  number
>;

/**
 * Deletes (or, without `apply`, counts) the auth rows nothing needs any more (issue #15). A
 * `login_throttle` row goes only when its window is over, its lock is over and its lock level has
 * decayed, so it neither blocks nor counts. Sessions are dead past their absolute expiry, revoked or not.
 */
export async function sweepAuth(
  prisma: Pick<
    PrismaClient,
    | "authSession"
    | "agentConnection"
    | "oAuthClient"
    | "authChallenge"
    | "passwordLink"
    | "loginThrottle"
    | "authEvent"
    | "learnerAccount"
    | "user"
  >,
  options: { apply: boolean; eventsRetentionDays?: number; now?: Date },
): Promise<SweepCounts> {
  const now = options.now ?? new Date();
  const t = now.getTime();
  const retention =
    options.eventsRetentionDays ?? DEFAULT_EVENTS_RETENTION_DAYS;
  const run = (
    table: {
      count: (a: { where: object }) => Promise<number>;
      deleteMany: (a: { where: object }) => Promise<{ count: number }>;
    },
    where: object,
  ) =>
    options.apply
      ? table.deleteMany({ where }).then((r) => r.count)
      : table.count({ where });
  return {
    sessions: await run(prisma.authSession, {
      absoluteExpiresAt: { lt: now },
    }),
    // Kept a month after they end, so a recent one can still be traced in the audit log.
    agents: await run(prisma.agentConnection, {
      OR: [
        { expiresAt: { lt: new Date(t - 30 * DAY_MS) } },
        { revokedAt: { lt: new Date(t - 30 * DAY_MS) } },
      ],
    }),
    // After the connections, which hold them: apps nobody connected, or not any more.
    oauthClients: await run(prisma.oAuthClient, {
      createdAt: { lt: new Date(t - 30 * DAY_MS) },
      connections: { none: {} },
    }),
    challenges: await run(prisma.authChallenge, {
      OR: [{ expiresAt: { lt: now } }, { usedAt: { not: null } }],
    }),
    links: await run(prisma.passwordLink, { expiresAt: { lt: now } }),
    throttle: await run(prisma.loginThrottle, {
      windowStart: { lt: new Date(t - LOCKOUT.windowMs) },
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
      AND: [
        {
          OR: [
            { lastLockAt: null },
            { lastLockAt: { lt: new Date(t - LOCKOUT.levelDecayMs) } },
          ],
        },
      ],
    }),
    events: await run(prisma.authEvent, {
      createdAt: { lt: new Date(t - retention * DAY_MS) },
    }),
    learners: await sweepUnconfirmedLearners(prisma, now, options.apply),
  };
}

/**
 * Learner sign-ups never confirmed: no password, older than an invitation and no live link left (a new link
 * would let them confirm, so they stay). Such an account never signed in, so its member rows hold nothing.
 * Without a live link nobody can set the password meanwhile, so deleting the rows first is safe.
 */
async function sweepUnconfirmedLearners(
  prisma: Pick<PrismaClient, "learnerAccount" | "user">,
  now: Date,
  apply: boolean,
): Promise<number> {
  const stale = {
    passwordHash: null,
    createdAt: {
      lt: new Date(now.getTime() - UNCONFIRMED_LEARNER_DAYS * DAY_MS),
    },
    members: { none: { passwordLink: { is: { expiresAt: { gte: now } } } } },
  };
  if (!apply) return prisma.learnerAccount.count({ where: stale });
  await prisma.user.deleteMany({ where: { learnerAccount: { is: stale } } });
  const { count } = await prisma.learnerAccount.deleteMany({
    where: { ...stale, members: { none: {} } },
  });
  return count;
}
