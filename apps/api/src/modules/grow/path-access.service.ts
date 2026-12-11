import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { CourseStatus, Prisma } from "@prisma/client";
import type { AuthenticatedUser } from "../../common/decorators";
import { PrismaService } from "../../prisma/prisma.service";
import { principalWhere } from "../org/principal";
import { PrincipalService } from "../org/principal.service";
import {
  courseAccess,
  decide,
  isCourseManager,
  type CourseNeed,
} from "./course-access";

/** Who can follow or manage a learning path: the course rules (D2, D9) applied to the path. */
@Injectable()
export class PathAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly principals: PrincipalService,
  ) {}

  async requirePath(user: AuthenticatedUser, pathId: string, need: CourseNeed) {
    const path = await this.prisma.learningPath.findFirst({
      where: { id: pathId, organizationId: user.orgId },
    });
    if (!path) throw new NotFoundException("Learning path not found");
    const assigned =
      path.restricted &&
      path.status === CourseStatus.PUBLISHED &&
      (await this.prisma.courseAssignment.count({
        where: {
          pathId,
          ...principalWhere(
            await this.principals.contextFor(user.id, user.orgId),
          ),
        },
      })) > 0;
    const access = courseAccess({
      manager: isCourseManager(user),
      status: path.status,
      restricted: path.restricted,
      assigned,
    });
    const decision = decide(access, need);
    if (decision === "NOT_FOUND")
      throw new NotFoundException("Learning path not found");
    if (decision === "FORBIDDEN")
      throw new ForbiddenException(
        "You do not have permission to perform this action",
      );
    return { path, canLearn: access.learn, canManage: access.manage };
  }

  /** Paths a user sees in lists: managers every path; learners the published ones open to them or assigned. */
  async visibleWhere(
    user: AuthenticatedUser,
  ): Promise<Prisma.LearningPathWhereInput> {
    if (isCourseManager(user)) return { organizationId: user.orgId };
    const ctx = await this.principals.contextFor(user.id, user.orgId);
    return {
      organizationId: user.orgId,
      status: CourseStatus.PUBLISHED,
      OR: [
        { restricted: false },
        { assignments: { some: principalWhere(ctx) } },
      ],
    };
  }
}
