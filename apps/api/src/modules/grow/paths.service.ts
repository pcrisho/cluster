import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import {
  CourseStatus,
  EnrollmentStatus,
  Prisma,
  type LearningPath,
} from "@prisma/client";
import { audit, type AuditAction } from "../../common/audit.helper";
import type { ActorContext, AuthenticatedUser } from "../../common/decorators";
import { PrismaService } from "../../prisma/prisma.service";
import { principalWhere } from "../org/principal";
import { derivedState, effectiveDue } from "./assignment-resolution";
import { AssignmentsService } from "./assignments.service";
import { isCourseManager } from "./course-access";
import { CourseAccessService } from "./course-access.service";
import { CourseRequirementsService } from "./course-requirements.service";
import type {
  CreatePathDto,
  SetPathCoursesDto,
  UpdatePathDto,
} from "./dto/path.dto";
import { LearningService, type Reach } from "./learning.service";
import { PathAccessService } from "./path-access.service";
import { pathProgress } from "./path-rules";

const COURSE_SELECT = {
  id: true,
  title: true,
  description: true,
  icon: true,
  iconType: true,
  emoji: true,
  status: true,
} satisfies Prisma.CourseSelect;

function pathSettings(path: LearningPath) {
  return {
    id: path.id,
    title: path.title,
    description: path.description,
    status: path.status,
    restricted: path.restricted,
    sequential: path.sequential,
    publishedAt: path.publishedAt,
    createdAt: path.createdAt,
    updatedAt: path.updatedAt,
  };
}

/** What keeps a path from being published: no published course, or a draft among them (P4). */
function pathProblem(statuses: CourseStatus[]) {
  if (statuses.includes(CourseStatus.DRAFT))
    return {
      code: "PATH_COURSE_NOT_PUBLISHED",
      message: "Publish its draft courses first",
    };
  if (!statuses.includes(CourseStatus.PUBLISHED))
    return { code: "PATH_EMPTY", message: "Add a published course first" };
  return null;
}

/** Learning paths: lifecycle and courses for course managers, progress for learners (docs/specs/grow/learning-paths/). */
@Injectable()
export class PathsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pathAccess: PathAccessService,
    private readonly courseAccess: CourseAccessService,
    private readonly requirements: CourseRequirementsService,
    private readonly assignments: AssignmentsService,
    private readonly learning: LearningService,
  ) {}

  /** Paths the user sees, with their progress in each; managers also see drafts and archived ones. */
  async list(user: AuthenticatedUser) {
    const reach = await this.learning.reach(user);
    const paths = await this.prisma.learningPath.findMany({
      where: await this.pathAccess.visibleWhere(user),
      include: this.learnerInclude(reach),
      orderBy: [{ title: "asc" }, { id: "asc" }],
    });
    const mine = await this.mine(
      user,
      paths.flatMap((p) => p.courses.map((c) => c.courseId)),
    );
    return paths.map((path) => {
      const { courses: _courses, ...rest } = this.summary(path, reach, mine);
      return rest;
    });
  }

  async detail(user: AuthenticatedUser, pathId: string) {
    const { path, canManage } = await this.pathAccess.requirePath(
      user,
      pathId,
      isCourseManager(user) ? "MANAGE" : "LEARN",
    );
    const reach = await this.learning.reach(user);
    const full = await this.prisma.learningPath.findUniqueOrThrow({
      where: { id: path.id },
      include: this.learnerInclude(reach),
    });
    const ids = full.courses.map((c) => c.courseId);
    const mine = await this.mine(user, ids);
    const started = new Set(mine.enrollmentOf.keys());
    const locks = await this.requirements.blockersFor(
      user,
      ids.filter((id) => !started.has(id)),
    );
    const { courses, ...summary } = this.summary(full, reach, mine);
    return {
      ...summary,
      canManage,
      courses: courses
        // Learners never see a draft or an archived course they did not take.
        .filter(
          (c) =>
            canManage ||
            c.course.status === CourseStatus.PUBLISHED ||
            mine.enrollmentOf.has(c.courseId),
        )
        .map((c) => ({
          ...c.course,
          available: mine.available.has(c.courseId),
          state: mine.enrollmentOf.get(c.courseId) ?? "NOT_STARTED",
          lockedBy: locks.get(c.courseId) ?? [],
        })),
    };
  }

  async create(
    user: AuthenticatedUser,
    actor: ActorContext,
    dto: CreatePathDto,
  ) {
    this.requireManager(user);
    const path = await this.prisma.$transaction(async (tx) => {
      const created = await tx.learningPath.create({
        data: {
          organizationId: user.orgId,
          title: dto.title,
          description: dto.description?.trim() || null,
          createdById: user.id,
        },
      });
      await this.audit(tx, actor, "LearningPath.CREATE", created.id, null, {
        title: created.title,
      });
      return created;
    });
    return pathSettings(path);
  }

  async update(
    user: AuthenticatedUser,
    actor: ActorContext,
    pathId: string,
    dto: UpdatePathDto,
  ) {
    const { path } = await this.pathAccess.requirePath(user, pathId, "MANAGE");
    const data: Prisma.LearningPathUpdateInput = {};
    if (dto.title !== undefined) data.title = dto.title;
    if (dto.description !== undefined)
      data.description = dto.description?.trim() || null;
    if (dto.restricted !== undefined) data.restricted = dto.restricted;
    if (dto.sequential !== undefined) data.sequential = dto.sequential;
    const updated = await this.prisma.$transaction(async (tx) => {
      if (
        dto.sequential === true &&
        !path.sequential &&
        path.status === CourseStatus.PUBLISHED
      )
        await this.requirements.assertAcyclic(tx, user.orgId, {
          pathId,
          courseIds: await this.courseIds(tx, pathId),
        });
      const row = await tx.learningPath.update({ where: { id: pathId }, data });
      await this.audit(
        tx,
        actor,
        "LearningPath.UPDATE",
        pathId,
        Object.fromEntries(
          Object.keys(data).map((k) => [k, path[k as keyof LearningPath]]),
        ),
        data as Record<string, unknown>,
      );
      return row;
    });
    return pathSettings(updated);
  }

  /** Replaces the ordered course list; a published path keeps a valid list and no cycles. */
  async setCourses(
    user: AuthenticatedUser,
    actor: ActorContext,
    pathId: string,
    dto: SetPathCoursesDto,
  ) {
    const { path } = await this.pathAccess.requirePath(user, pathId, "MANAGE");
    const ids = [...new Set(dto.courseIds)];
    const courses = await this.prisma.course.findMany({
      where: { id: { in: ids }, organizationId: user.orgId },
      select: { id: true, status: true },
    });
    if (courses.length !== ids.length)
      throw new BadRequestException({
        code: "PATH_COURSES_INVALID",
        message: "Some of these courses do not exist",
      });
    const published = path.status === CourseStatus.PUBLISHED;
    const problem = published && pathProblem(courses.map((c) => c.status));
    if (problem) throw new BadRequestException(problem);
    await this.prisma.$transaction(async (tx) => {
      const before = await this.courseIds(tx, pathId);
      if (published && path.sequential)
        await this.requirements.assertAcyclic(tx, user.orgId, {
          pathId,
          courseIds: ids,
        });
      await tx.learningPathCourse.deleteMany({ where: { pathId } });
      await tx.learningPathCourse.createMany({
        data: ids.map((courseId, position) => ({ pathId, courseId, position })),
      });
      await tx.learningPath.update({
        where: { id: pathId },
        data: { updatedAt: new Date() },
      });
      await this.audit(
        tx,
        actor,
        "LearningPath.SET_COURSES",
        pathId,
        { courseIds: before },
        { courseIds: ids },
      );
    });
    return this.detail(user, pathId);
  }

  async publish(user: AuthenticatedUser, actor: ActorContext, pathId: string) {
    const { path } = await this.pathAccess.requirePath(user, pathId, "MANAGE");
    const result = await this.transition(
      actor,
      path,
      CourseStatus.DRAFT,
      CourseStatus.PUBLISHED,
      "LearningPath.PUBLISH",
    );
    // Assigned while it was a draft: people hear about it now. Restoring notifies nobody.
    if (!path.publishedAt)
      await this.assignments.notifyOnFirstPublish("path", path);
    return result;
  }

  async archive(user: AuthenticatedUser, actor: ActorContext, pathId: string) {
    const { path } = await this.pathAccess.requirePath(user, pathId, "MANAGE");
    return this.transition(
      actor,
      path,
      CourseStatus.PUBLISHED,
      CourseStatus.ARCHIVED,
      "LearningPath.ARCHIVE",
    );
  }

  async restore(user: AuthenticatedUser, actor: ActorContext, pathId: string) {
    const { path } = await this.pathAccess.requirePath(user, pathId, "MANAGE");
    return this.transition(
      actor,
      path,
      CourseStatus.ARCHIVED,
      CourseStatus.PUBLISHED,
      "LearningPath.RESTORE",
    );
  }

  /** Only a path that was never published: one that was may hold someone's mandatory history (D12). */
  async remove(user: AuthenticatedUser, actor: ActorContext, pathId: string) {
    const { path } = await this.pathAccess.requirePath(user, pathId, "MANAGE");
    const published = {
      code: "PATH_PUBLISHED",
      message: "Archive it instead",
    };
    if (path.publishedAt) throw new ConflictException(published);
    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.learningPath.deleteMany({
        where: { id: pathId, publishedAt: null },
      });
      if (deleted.count === 0) throw new ConflictException(published);
      await this.audit(
        tx,
        actor,
        "LearningPath.DELETE",
        pathId,
        { title: path.title },
        null,
      );
    });
  }

  private async transition(
    actor: ActorContext,
    path: LearningPath,
    from: CourseStatus,
    to: CourseStatus,
    action: AuditAction,
  ) {
    const wrongState = {
      code: "PATH_STATE",
      message: `Only a ${from.toLowerCase()} path can do this`,
    };
    if (path.status !== from) throw new ConflictException(wrongState);
    await this.prisma.$transaction(async (tx) => {
      if (to === CourseStatus.PUBLISHED) {
        const courses = await tx.learningPathCourse.findMany({
          where: { pathId: path.id },
          orderBy: { position: "asc" },
          select: { courseId: true, course: { select: { status: true } } },
        });
        const problem = pathProblem(courses.map((c) => c.course.status));
        if (problem) throw new BadRequestException(problem);
        if (path.sequential)
          await this.requirements.assertAcyclic(tx, actor.orgId, {
            pathId: path.id,
            courseIds: courses.map((c) => c.courseId),
          });
      }
      // The status guard makes a double click change it once.
      const changed = await tx.learningPath.updateMany({
        where: { id: path.id, status: from },
        data: {
          status: to,
          ...(to === CourseStatus.PUBLISHED && !path.publishedAt
            ? { publishedAt: new Date() }
            : {}),
        },
      });
      if (changed.count === 0) throw new ConflictException(wrongState);
      await this.audit(
        tx,
        actor,
        action,
        path.id,
        { status: from },
        { status: to },
      );
    });
    return pathSettings(
      await this.prisma.learningPath.findUniqueOrThrow({
        where: { id: path.id },
      }),
    );
  }

  private learnerInclude(reach: Reach) {
    return {
      courses: {
        orderBy: { position: "asc" },
        select: { courseId: true, course: { select: COURSE_SELECT } },
      },
      assignments: { where: principalWhere(reach.ctx) },
    } satisfies Prisma.LearningPathInclude;
  }

  /** Of these courses, the ones the user can take and their enrolments. */
  private async mine(user: AuthenticatedUser, courseIds: string[]) {
    const ids = [...new Set(courseIds)];
    const [learnable, enrollments] = await Promise.all([
      this.prisma.course.findMany({
        where: {
          AND: [
            await this.courseAccess.learnableWhere(user),
            { id: { in: ids } },
          ],
        },
        select: { id: true },
      }),
      this.prisma.enrollment.findMany({
        where: { userId: user.id, courseId: { in: ids } },
        select: { courseId: true, status: true },
      }),
    ]);
    return {
      available: new Set(learnable.map((c) => c.id)),
      enrollmentOf: new Map(
        enrollments.map((e) => [e.courseId, e.status as EnrollmentStatus]),
      ),
    };
  }

  /** A path with what it means for this learner: required or not, due date, state and progress (P8, P9). */
  private summary(
    path: Prisma.LearningPathGetPayload<{
      include: ReturnType<PathsService["learnerInclude"]>;
    }>,
    reach: Reach,
    mine: Awaited<ReturnType<PathsService["mine"]>>,
  ) {
    const due = effectiveDue(
      path.status === CourseStatus.PUBLISHED ? path.assignments : [],
      reach.assignmentChangedAt,
      reach.timeZone,
    );
    const progress = pathProgress(
      path.courses
        .filter((c) => c.course.status === CourseStatus.PUBLISHED)
        .map((c) => c.courseId),
      mine.available,
      mine.enrollmentOf,
    );
    return {
      ...pathSettings(path),
      courseCount: progress.total,
      courses: path.courses,
      mandatory: due.mandatory,
      dueAt: due.dueAt,
      state: derivedState({
        enrollment: progress.status,
        dueAt: due.dueAt,
        today: reach.today,
      }),
      progress: { done: progress.done, total: progress.total },
    };
  }

  private async courseIds(db: Prisma.TransactionClient, pathId: string) {
    return (
      await db.learningPathCourse.findMany({
        where: { pathId },
        orderBy: { position: "asc" },
        select: { courseId: true },
      })
    ).map((c) => c.courseId);
  }

  private requireManager(user: AuthenticatedUser) {
    if (!isCourseManager(user))
      throw new ForbiddenException(
        "You do not have permission to manage learning paths",
      );
  }

  private audit(
    tx: Prisma.TransactionClient,
    actor: ActorContext,
    action: AuditAction,
    entityId: string,
    oldValues: Record<string, unknown> | null,
    newValues: Record<string, unknown> | null,
  ) {
    return audit(tx, {
      action,
      actorId: actor.userId,
      organizationId: actor.orgId,
      entityType: "LearningPath",
      entityId,
      oldValues,
      newValues,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
  }
}
