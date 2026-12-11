import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { AuthenticatedUser } from "../../common/decorators";
import { loadInstanceSettings } from "../../common/instance-settings";
import { PrismaService } from "../../prisma/prisma.service";
import { principalWhere } from "../org/principal";
import { PrincipalService } from "../org/principal.service";
import {
  courseAccess,
  decide,
  externalCourseWhere,
  isCourseManager,
  reachedWhere,
  visibleCourseWhere,
  type CourseNeed,
} from "./course-access";

/** The one place that decides who can learn or manage which course. Invisible courses look missing (404). */
@Injectable()
export class CourseAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly principals: PrincipalService,
  ) {}

  /** A course of the user's organization they may use this way, with what else they may do with it. */
  async requireCourse(
    user: AuthenticatedUser,
    courseId: string,
    need: CourseNeed,
  ) {
    const found = await this.accessFor(user, courseId);
    if (!found) throw new NotFoundException("Course not found");
    const { course, access } = found;
    const decision = decide(access, need);
    if (decision === "NOT_FOUND")
      throw new NotFoundException("Course not found");
    if (decision === "FORBIDDEN")
      throw new ForbiddenException(
        "You do not have permission to perform this action",
      );
    return { course, canLearn: access.learn, canManage: access.manage };
  }

  /** Whether the user may see the course at all (learn or manage): the rule for its stored files. */
  async canRead(user: AuthenticatedUser, courseId: string): Promise<boolean> {
    const found = await this.accessFor(user, courseId);
    return !!found && (found.access.learn || found.access.manage);
  }

  private async accessFor(user: AuthenticatedUser, courseId: string) {
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, organizationId: user.orgId },
    });
    if (!course) return null;
    if (user.isExternal) {
      // The list filter decides the single course too, so both always agree.
      const learn =
        (await this.prisma.course.count({
          where: { AND: [{ id: course.id }, await this.externalWhere(user)] },
        })) > 0;
      return { course, access: { learn, manage: false, visible: learn } };
    }
    // Only a restricted, published course needs to know who it is assigned to.
    const assigned =
      course.restricted &&
      course.status === "PUBLISHED" &&
      (await this.isAssigned(user, course.id));
    const access = courseAccess({
      manager: isCourseManager(user),
      status: course.status,
      restricted: course.restricted,
      assigned,
    });
    return { course, access };
  }

  /** Filter for course lists. */
  async visibleWhere(
    user: AuthenticatedUser,
  ): Promise<Prisma.CourseWhereInput> {
    if (user.isExternal) return this.externalWhere(user);
    const manager = isCourseManager(user);
    const ctx = manager
      ? { userId: user.id, orgNodeIds: [], positionId: null }
      : await this.principals.contextFor(user.id, user.orgId);
    return visibleCourseWhere(user.orgId, manager, ctx);
  }

  /** Filter for the courses a user can learn (catalog, My learning): the learner rule, for managers too. */
  async learnableWhere(
    user: AuthenticatedUser,
  ): Promise<Prisma.CourseWhereInput> {
    if (user.isExternal) return this.externalWhere(user);
    const ctx = await this.principals.contextFor(user.id, user.orgId);
    return visibleCourseWhere(user.orgId, false, ctx);
  }

  private async externalWhere(
    user: AuthenticatedUser,
  ): Promise<Prisma.CourseWhereInput> {
    return externalCourseWhere(
      user.orgId,
      user.id,
      await loadInstanceSettings(this.prisma),
    );
  }

  private async isAssigned(
    user: AuthenticatedUser,
    courseId: string,
  ): Promise<boolean> {
    const ctx = await this.principals.contextFor(user.id, user.orgId);
    return (
      (await this.prisma.course.count({
        where: { id: courseId, ...reachedWhere(principalWhere(ctx)) },
      })) > 0
    );
  }
}
