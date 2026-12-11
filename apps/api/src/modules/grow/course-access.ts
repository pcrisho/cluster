import {
  Capability,
  CourseStatus,
  Prisma,
  UserRole,
  type InstanceSettings,
} from "@prisma/client";
import { principalWhere, type PrincipalContext } from "../org/principal";
import { publicVisibleWhere } from "../../common/public-course";

export type CourseNeed = "LEARN" | "MANAGE";
export type Decision = "OK" | "FORBIDDEN" | "NOT_FOUND";

/** Course managers can author, assign, review and archive any course of the organization. Never an external learner. */
export function isCourseManager(user: {
  role: UserRole | string;
  capabilities: (Capability | string)[];
  isExternal?: boolean;
}): boolean {
  return (
    !user.isExternal &&
    (user.role === UserRole.ADMIN ||
      user.capabilities.includes(Capability.GROW_COURSE_MANAGE))
  );
}

/** What one user may do with one course of their organization. */
export function courseAccess(input: {
  manager: boolean;
  status: CourseStatus;
  restricted: boolean;
  /** Reached by an assignment (user, area with its ancestors, or position). */
  assigned: boolean;
}) {
  const learn =
    input.status === CourseStatus.PUBLISHED &&
    (!input.restricted || input.assigned);
  return { learn, manage: input.manager, visible: learn || input.manager };
}

/** Invisible courses look missing (404); visible ones the user cannot use this way answer 403. */
export function decide(
  access: ReturnType<typeof courseAccess>,
  need: CourseNeed,
): Decision {
  if (need === "MANAGE")
    return access.manage ? "OK" : access.learn ? "FORBIDDEN" : "NOT_FOUND";
  return access.learn ? "OK" : "NOT_FOUND";
}

/** Courses a user sees in lists: managers see every course; learners the published ones open to them or assigned. */
export function visibleCourseWhere(
  orgId: string,
  manager: boolean,
  ctx: PrincipalContext,
): Prisma.CourseWhereInput {
  if (manager) return { organizationId: orgId };
  return {
    organizationId: orgId,
    status: CourseStatus.PUBLISHED,
    OR: [{ restricted: false }, reachedWhere(principalWhere(ctx))],
  };
}

/**
 * What an external learner reaches (docs/specs/grow/public-courses E8, E9): published courses of their
 * organization that are public-visible or that they already enrolled in (a course that stopped being public,
 * or became restricted, stays open to them). Never assignments or paths.
 */
export function externalCourseWhere(
  orgId: string,
  userId: string,
  settings: Pick<InstanceSettings, "availableModules" | "publicCoursesAllowed">,
): Prisma.CourseWhereInput {
  return {
    organizationId: orgId,
    status: CourseStatus.PUBLISHED,
    OR: [publicVisibleWhere(settings), { enrollments: { some: { userId } } }],
  };
}

/** Courses with an assignment matching `assignment`: on the course itself or on a published path holding it (P8). */
export function reachedWhere(
  assignment: Prisma.CourseAssignmentWhereInput,
): Prisma.CourseWhereInput {
  return {
    OR: [
      { assignments: { some: assignment } },
      {
        pathLinks: {
          some: {
            path: {
              status: CourseStatus.PUBLISHED,
              assignments: { some: assignment },
            },
          },
        },
      },
    ],
  };
}
