import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { CourseStatus, EnrollmentStatus, Prisma } from "@prisma/client";
import { audit } from "../../common/audit.helper";
import type { ActorContext, AuthenticatedUser } from "../../common/decorators";
import { PrismaService } from "../../prisma/prisma.service";
import { CourseAccessService } from "./course-access.service";
import { blockers, hasCycle, requirementMap } from "./path-rules";

type Db = Prisma.TransactionClient | PrismaService;

/** A pending change to check before it is written: one course's prerequisites, or one path's order (null: it stops counting). */
export type GraphChange =
  | { courseId: string; prerequisiteIds: string[] }
  | { pathId: string; courseIds: string[] | null };

const MAX_PREREQUISITES = 20;

/**
 * Course requirements (P1, P2, P5–P7): explicit prerequisites plus the order of published sequential
 * paths. The one place that says which courses block a learner.
 */
@Injectable()
export class CourseRequirementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CourseAccessService,
  ) {}

  /** For course managers: what the course requires, in title order. */
  async list(user: AuthenticatedUser, courseId: string) {
    await this.access.requireCourse(user, courseId, "MANAGE");
    const rows = await this.prisma.coursePrerequisite.findMany({
      where: { courseId },
      select: {
        prerequisite: { select: { id: true, title: true, status: true } },
      },
    });
    return rows
      .map((r) => r.prerequisite)
      .sort((a, b) => a.title.localeCompare(b.title));
  }

  /** Replaces the course's prerequisites; refuses another organization's course, itself and a cycle. */
  async set(
    user: AuthenticatedUser,
    actor: ActorContext,
    courseId: string,
    prerequisiteIds: string[],
  ) {
    await this.access.requireCourse(user, courseId, "MANAGE");
    const ids = [...new Set(prerequisiteIds)];
    if (ids.includes(courseId) || ids.length > MAX_PREREQUISITES)
      throw new BadRequestException({
        code: "PREREQUISITE_INVALID",
        message: `A course cannot require itself or more than ${MAX_PREREQUISITES} courses`,
      });
    const found = await this.prisma.course.count({
      where: { id: { in: ids }, organizationId: user.orgId },
    });
    if (found !== ids.length)
      throw new BadRequestException({
        code: "PREREQUISITE_INVALID",
        message: "Some of these courses do not exist",
      });
    const before = await this.list(user, courseId);
    // shortcut: two managers saving crossing requirements at the same instant can both pass the cycle check; serialize if it ever matters.
    await this.prisma.$transaction(async (tx) => {
      await this.assertAcyclic(tx, user.orgId, {
        courseId,
        prerequisiteIds: ids,
      });
      await tx.coursePrerequisite.deleteMany({ where: { courseId } });
      await tx.coursePrerequisite.createMany({
        data: ids.map((prerequisiteId) => ({ courseId, prerequisiteId })),
      });
      await audit(tx, {
        action: "Course.SET_PREREQUISITES",
        actorId: actor.userId,
        organizationId: actor.orgId,
        entityType: "Course",
        entityId: courseId,
        oldValues: { prerequisiteIds: before.map((c) => c.id) },
        newValues: { prerequisiteIds: ids },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });
    });
    return this.list(user, courseId);
  }

  /** 400 PREREQUISITE_CYCLE when the change would make a course require itself (P6). */
  async assertAcyclic(db: Db, orgId: string, change: GraphChange) {
    if (hasCycle(await this.graph(db, orgId, change)))
      throw new BadRequestException({
        code: "PREREQUISITE_CYCLE",
        message: "A course would end up requiring itself",
      });
  }

  /**
   * For each course, the requirements blocking this learner: ones they can take and have not completed.
   * Whoever already started a course is never blocked in it (P7): callers check the enrolment.
   */
  async blockersFor(user: AuthenticatedUser, courseIds: string[]) {
    const graph = await this.graph(this.prisma, user.orgId);
    const required = [
      ...new Set(courseIds.flatMap((id) => [...(graph.get(id) ?? [])])),
    ];
    const result = new Map<string, { id: string; title: string }[]>();
    if (required.length === 0) return result;
    const [learnable, completed] = await Promise.all([
      this.prisma.course.findMany({
        where: {
          AND: [
            await this.access.learnableWhere(user),
            { id: { in: required } },
          ],
        },
        select: { id: true, title: true },
      }),
      this.prisma.enrollment.findMany({
        where: {
          userId: user.id,
          courseId: { in: required },
          status: EnrollmentStatus.COMPLETED,
        },
        select: { courseId: true },
      }),
    ]);
    const titleOf = new Map(learnable.map((c) => [c.id, c.title]));
    const done = new Set(completed.map((e) => e.courseId));
    for (const id of courseIds) {
      const blocking = blockers(
        graph.get(id) ?? [],
        new Set(titleOf.keys()),
        done,
      );
      if (blocking.length > 0)
        result.set(
          id,
          blocking.map((b) => ({ id: b, title: titleOf.get(b)! })),
        );
    }
    return result;
  }

  /** 409 COURSE_LOCKED unless the learner already started the course or nothing blocks it (P1, P7). */
  async assertUnlocked(
    user: AuthenticatedUser,
    courseId: string,
    started: boolean,
  ) {
    if (started) return;
    const blocking = (await this.blockersFor(user, [courseId])).get(courseId);
    if (blocking)
      throw new ConflictException({
        code: "COURSE_LOCKED",
        message: `Complete "${blocking[0].title}" first`,
        courses: blocking,
        params: { title: blocking[0].title },
      });
  }

  private async graph(db: Db, orgId: string, change?: GraphChange) {
    const [prerequisites, paths] = await Promise.all([
      db.coursePrerequisite.findMany({
        where: { course: { organizationId: orgId } },
        select: { courseId: true, prerequisiteId: true },
      }),
      db.learningPath.findMany({
        where: {
          organizationId: orgId,
          status: CourseStatus.PUBLISHED,
          sequential: true,
        },
        select: {
          id: true,
          courses: { orderBy: { position: "asc" }, select: { courseId: true } },
        },
      }),
    ]);
    let edges = prerequisites;
    let orders = new Map(
      paths.map((p) => [p.id, p.courses.map((c) => c.courseId)]),
    );
    if (change && "prerequisiteIds" in change)
      edges = [
        ...edges.filter((e) => e.courseId !== change.courseId),
        ...change.prerequisiteIds.map((prerequisiteId) => ({
          courseId: change.courseId,
          prerequisiteId,
        })),
      ];
    if (change && "pathId" in change) {
      orders = new Map(orders);
      if (change.courseIds) orders.set(change.pathId, change.courseIds);
      else orders.delete(change.pathId);
    }
    return requirementMap(edges, [...orders.values()]);
  }
}
