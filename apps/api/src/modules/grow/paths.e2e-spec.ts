import { INestApplication } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import request from "supertest";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { createActor, createTestApp, type TestActor } from "../../test-helpers";

/** Learning paths and course prerequisites (docs/specs/grow/learning-paths/). */
describe("GROW learning paths and prerequisites e2e", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let http: ReturnType<typeof request>;
  let admin: TestActor;
  let author: TestActor;
  let learner: TestActor;
  let outsider: TestActor;
  let area: string;

  const LESSON = {
    kind: "text",
    doc: { type: "doc", content: [{ type: "paragraph" }] },
  };

  /** A published course with one lesson. */
  const course = async (
    data: Partial<Prisma.CourseUncheckedCreateInput> = {},
  ) => {
    const created = await prisma.course.create({
      data: {
        organizationId: admin.orgId,
        title: "Course",
        createdById: admin.id,
        status: "PUBLISHED",
        publishedAt: new Date(),
        ...data,
      },
    });
    const section = await prisma.courseSection.create({
      data: { courseId: created.id, title: "S", position: 0 },
    });
    const step = await prisma.courseStep.create({
      data: {
        courseId: created.id,
        sectionId: section.id,
        type: "LESSON",
        title: "one",
        position: 0,
        content: LESSON,
      },
    });
    return { id: created.id, stepId: step.id };
  };
  const finish = (userId: string, courseId: string) =>
    prisma.enrollment.create({
      data: { userId, courseId, status: "COMPLETED", completedAt: new Date() },
    });
  const grow = (
    method: "get" | "post" | "patch" | "put" | "delete",
    who: TestActor,
    path: string,
  ) => http[method](`/api/v1/grow${path}`).set(who.auth);

  /** A path made through the API, published unless told otherwise. */
  const path = async (courseIds: string[], publish = true, title = "Path") => {
    const { id } = (
      await grow("post", author, "/paths").send({ title }).expect(201)
    ).body as { id: string };
    await grow("put", author, `/paths/${id}/courses`)
      .send({ courseIds })
      .expect(200);
    if (publish) await grow("post", author, `/paths/${id}/publish`).expect(200);
    return id;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(SystemPrismaService);
    http = request(app.getHttpServer());
    admin = await createActor(app, "lp-admin", "ADMIN");
    author = await createActor(app, "lp-author", "COLLABORATOR", admin.orgId);
    learner = await createActor(app, "lp-learner", "COLLABORATOR", admin.orgId);
    outsider = await createActor(app, "lp-out", "ADMIN");
    await prisma.userCapability.create({
      data: {
        userId: author.id,
        capability: "GROW_COURSE_MANAGE",
        grantedById: admin.id,
      },
    });
    area = (
      await prisma.orgNode.create({
        data: { name: "Plant", organizationId: admin.orgId },
      })
    ).id;
    await prisma.userProfile.create({
      data: { userId: learner.id, orgNodeId: area },
    });
  });

  afterAll(async () => app?.close());

  describe("authoring", () => {
    it("only course managers create paths; a learner sees no draft", async () => {
      await grow("post", learner, "/paths").send({ title: "Nope" }).expect(403);
      const id = await path([], false);
      await grow("get", learner, `/paths/${id}`).expect(404);
      await grow("patch", learner, `/paths/${id}`)
        .send({ title: "x" })
        .expect(404);
    });

    it("publishes only with a published course and no drafts, and keeps the list valid once published", async () => {
      const draft = await course({ status: "DRAFT", publishedAt: null });
      const live = await course();
      const empty = await path([], false);
      expect(
        (await grow("post", author, `/paths/${empty}/publish`).expect(400)).body
          .code,
      ).toBe("PATH_EMPTY");
      const withDraft = await path([live.id, draft.id], false);
      expect(
        (await grow("post", author, `/paths/${withDraft}/publish`).expect(400))
          .body.code,
      ).toBe("PATH_COURSE_NOT_PUBLISHED");
      const ok = await path([live.id]);
      expect(
        (
          await grow("put", author, `/paths/${ok}/courses`)
            .send({ courseIds: [live.id, draft.id] })
            .expect(400)
        ).body.code,
      ).toBe("PATH_COURSE_NOT_PUBLISHED");
    });

    it("archives a published path instead of deleting it, and deletes a never-published one", async () => {
      const c = await course();
      const published = await path([c.id]);
      expect(
        (await grow("delete", author, `/paths/${published}`).expect(409)).body
          .code,
      ).toBe("PATH_PUBLISHED");
      await grow("post", author, `/paths/${published}/archive`).expect(200);
      await grow("post", author, `/paths/${published}/restore`).expect(200);
      const draft = await path([c.id], false);
      await grow("delete", author, `/paths/${draft}`).expect(204);
      expect(await prisma.learningPath.count({ where: { id: draft } })).toBe(0);
      expect(
        await prisma.auditLog.count({
          where: { entityId: published, action: "LearningPath.ARCHIVE" },
        }),
      ).toBe(1);
    });
  });

  describe("isolation", () => {
    it("another organization can neither read nor change a path, its courses, assignments or prerequisites", async () => {
      const c = await course();
      const id = await path([c.id]);
      await grow("get", outsider, `/paths/${id}`).expect(404);
      await grow("patch", outsider, `/paths/${id}`)
        .send({ title: "x" })
        .expect(404);
      await grow("put", outsider, `/paths/${id}/courses`)
        .send({ courseIds: [] })
        .expect(404);
      await grow("post", outsider, `/paths/${id}/archive`).expect(404);
      await grow("delete", outsider, `/paths/${id}`).expect(404);
      await grow("get", outsider, `/paths/${id}/assignments`).expect(404);
      await grow("post", outsider, `/paths/${id}/assignments`)
        .send({ principalType: "USER", principalId: outsider.id })
        .expect(404);
      await grow("get", outsider, `/courses/${c.id}/prerequisites`).expect(404);
      await grow("put", outsider, `/courses/${c.id}/prerequisites`)
        .send({ courseIds: [] })
        .expect(404);
      expect((await grow("get", outsider, "/paths").expect(200)).body).toEqual(
        [],
      );

      const theirs = await prisma.course.create({
        data: {
          organizationId: outsider.orgId,
          title: "Theirs",
          createdById: outsider.id,
        },
      });
      await grow("put", author, `/paths/${id}/courses`)
        .send({ courseIds: [theirs.id] })
        .expect(400);
      await grow("put", author, `/courses/${c.id}/prerequisites`)
        .send({ courseIds: [theirs.id] })
        .expect(400);
      const assignment = await prisma.courseAssignment.create({
        data: { pathId: id, userId: learner.id, createdById: author.id },
      });
      await grow("patch", outsider, `/assignments/${assignment.id}`)
        .send({ mandatory: false })
        .expect(404);
      await grow("delete", outsider, `/assignments/${assignment.id}`).expect(
        404,
      );
    });
  });

  describe("prerequisites", () => {
    it("block starting a course until they are completed (P1)", async () => {
      const first = await course({ title: "Basics" });
      const second = await course({ title: "Advanced" });
      await grow("put", author, `/courses/${second.id}/prerequisites`)
        .send({ courseIds: [first.id] })
        .expect(200);

      const overview = (
        await grow("get", learner, `/courses/${second.id}`).expect(200)
      ).body;
      expect(overview.lockedBy).toEqual([{ id: first.id, title: "Basics" }]);
      expect(
        (
          await grow("post", learner, `/courses/${second.id}/enroll`).expect(
            409,
          )
        ).body.code,
      ).toBe("COURSE_LOCKED");
      await grow(
        "get",
        learner,
        `/courses/${second.id}/steps/${second.stepId}`,
      ).expect(409);
      await grow(
        "post",
        learner,
        `/courses/${second.id}/steps/${second.stepId}/complete`,
      ).expect(409);
      expect(
        await prisma.enrollment.count({
          where: { courseId: second.id, userId: learner.id },
        }),
      ).toBe(0);
      // A manager's preview is never blocked.
      await grow(
        "get",
        author,
        `/courses/${second.id}/steps/${second.stepId}?preview=1`,
      ).expect(200);

      await finish(learner.id, first.id);
      expect(
        (await grow("get", learner, `/courses/${second.id}`).expect(200)).body
          .lockedBy,
      ).toEqual([]);
      await grow("post", learner, `/courses/${second.id}/enroll`).expect(200);
    });

    it("ignores a requirement the learner cannot take (P2)", async () => {
      const hidden = await course({ title: "Hidden", restricted: true });
      const archived = await course({ title: "Old", status: "ARCHIVED" });
      const target = await course();
      await grow("put", author, `/courses/${target.id}/prerequisites`)
        .send({ courseIds: [hidden.id, archived.id] })
        .expect(200);
      expect(
        (await grow("get", learner, `/courses/${target.id}`).expect(200)).body
          .lockedBy,
      ).toEqual([]);
      await grow("post", learner, `/courses/${target.id}/enroll`).expect(200);
    });

    it("never locks a course already started (P7)", async () => {
      const first = await course();
      const second = await course();
      await grow("post", learner, `/courses/${second.id}/enroll`).expect(200);
      await grow("put", author, `/courses/${second.id}/prerequisites`)
        .send({ courseIds: [first.id] })
        .expect(200);
      await grow(
        "get",
        learner,
        `/courses/${second.id}/steps/${second.stepId}`,
      ).expect(200);
      await grow(
        "post",
        learner,
        `/courses/${second.id}/steps/${second.stepId}/complete`,
      ).expect(200);
    });

    it("refuses itself, a cycle, and a learner editing them", async () => {
      const a = await course();
      const b = await course();
      await grow("put", learner, `/courses/${a.id}/prerequisites`)
        .send({ courseIds: [b.id] })
        .expect(403);
      await grow("put", author, `/courses/${a.id}/prerequisites`)
        .send({ courseIds: [a.id] })
        .expect(400);
      await grow("put", author, `/courses/${a.id}/prerequisites`)
        .send({ courseIds: [b.id] })
        .expect(200);
      expect(
        (
          await grow("put", author, `/courses/${b.id}/prerequisites`)
            .send({ courseIds: [a.id] })
            .expect(400)
        ).body.code,
      ).toBe("PREREQUISITE_CYCLE");
      // The path order counts too (P5, P6).
      const p = await path([a.id, b.id], false);
      expect(
        (await grow("post", author, `/paths/${p}/publish`).expect(400)).body
          .code,
      ).toBe("PREREQUISITE_CYCLE");
      const listed = (
        await grow("get", author, `/courses/${a.id}/prerequisites`).expect(200)
      ).body;
      expect(listed.map((c: { id: string }) => c.id)).toEqual([b.id]);
    });
  });

  describe("sequential paths", () => {
    it("lock each course behind the earlier ones, unless the path is not sequential (P5)", async () => {
      const one = await course({ title: "One" });
      const two = await course({ title: "Two" });
      const id = await path([one.id, two.id]);
      const detail = (await grow("get", learner, `/paths/${id}`).expect(200))
        .body;
      expect(
        detail.courses.map((c: { id: string; lockedBy: unknown[] }) => [
          c.id,
          c.lockedBy.length,
        ]),
      ).toEqual([
        [one.id, 0],
        [two.id, 1],
      ]);
      await grow("post", learner, `/courses/${two.id}/enroll`).expect(409);

      await grow("patch", author, `/paths/${id}`)
        .send({ sequential: false })
        .expect(200);
      await grow("post", learner, `/courses/${two.id}/enroll`).expect(200);
    });
  });

  describe("assignment and progress", () => {
    it("a mandatory path makes its courses required with the path's due date, restricted ones included (P8)", async () => {
      const open = await course({ title: "Open" });
      const restricted = await course({
        title: "Restricted",
        restricted: true,
      });
      const direct = await course({ title: "Direct" });
      const id = await path(
        [open.id, restricted.id, direct.id],
        true,
        "Onboarding",
      );
      await prisma.courseAssignment.create({
        data: {
          courseId: direct.id,
          userId: learner.id,
          dueAt: new Date("2030-01-01T00:00:00Z"),
          createdById: author.id,
        },
      });
      await grow("post", author, `/paths/${id}/assignments`)
        .send({
          principalType: "ORG_NODE",
          principalId: area,
          dueAt: "2029-06-30",
        })
        .expect(201);
      expect(
        await prisma.notification.count({
          where: { userId: learner.id, type: "grow:path:assigned" },
        }),
      ).toBe(1);

      const required = (await grow("get", learner, "/learning").expect(200))
        .body.required as {
        id: string;
        dueAt: string;
      }[];
      const dueOf = new Map(required.map((c) => [c.id, c.dueAt]));
      expect(dueOf.get(open.id)).toBe("2029-06-30");
      expect(dueOf.get(restricted.id)).toBe("2029-06-30");
      // Direct and path assignments merge: the earliest date wins, one row (edge case 6).
      expect(dueOf.get(direct.id)).toBe("2029-06-30");
      expect(required.filter((c) => c.id === direct.id)).toHaveLength(1);

      await finish(learner.id, open.id);
      const detail = (await grow("get", learner, `/paths/${id}`).expect(200))
        .body;
      expect(detail).toMatchObject({
        mandatory: true,
        dueAt: "2029-06-30",
        state: "IN_PROGRESS",
        progress: { done: 1, total: 3 },
      });
      const listed = (
        await grow("get", learner, "/paths").expect(200)
      ).body.find((p: { id: string }) => p.id === id);
      expect(listed.progress).toEqual({ done: 1, total: 3 });

      // A new course reopens the path (P9); archiving one takes it out of the totals.
      const extra = await course({ title: "Extra" });
      await grow("put", author, `/paths/${id}/courses`)
        .send({ courseIds: [open.id, restricted.id, direct.id, extra.id] })
        .expect(200);
      await prisma.course.update({
        where: { id: restricted.id },
        data: { status: "ARCHIVED" },
      });
      expect(
        (await grow("get", learner, `/paths/${id}`).expect(200)).body.progress,
      ).toEqual({ done: 1, total: 3 });

      // An archived path stops being required.
      await grow("post", author, `/paths/${id}/archive`).expect(200);
      const after = (await grow("get", learner, "/learning").expect(200)).body
        .required as { id: string }[];
      expect(after.map((c) => c.id)).not.toContain(open.id);
      expect(after.map((c) => c.id)).toContain(direct.id);
    });
  });

  describe("reports", () => {
    it("filters the compliance report by path and sums each person's path", async () => {
      const a = await course({ title: "R1" });
      const b = await course({ title: "R2" });
      const other = await course({ title: "Elsewhere" });
      const id = await path([a.id, b.id], true, "Reported");
      await grow("post", author, `/paths/${id}/assignments`)
        .send({ principalType: "USER", principalId: learner.id })
        .expect(201);
      await prisma.courseAssignment.create({
        data: {
          courseId: other.id,
          userId: learner.id,
          createdById: author.id,
        },
      });
      await finish(learner.id, a.id);

      const filtered = (
        await grow(
          "get",
          admin,
          `/reports/compliance?pathId=${id}&q=lp-learner`,
        ).expect(200)
      ).body;
      expect(
        filtered.rows.map((r: { courseId: string }) => r.courseId).sort(),
      ).toEqual([a.id, b.id].sort());
      expect(filtered.filters.paths.map((p: { id: string }) => p.id)).toContain(
        id,
      );

      const paths = (
        await grow(
          "get",
          admin,
          `/reports/compliance/paths?pathId=${id}`,
        ).expect(200)
      ).body;
      expect(paths.rows).toEqual([
        expect.objectContaining({
          userId: learner.id,
          pathId: id,
          progress: { done: 1, total: 2 },
          state: "IN_PROGRESS",
        }),
      ]);
      await grow("get", learner, "/reports/compliance/paths").expect(403);
      const theirs = (
        await grow(
          "get",
          outsider,
          `/reports/compliance/paths?pathId=${id}`,
        ).expect(200)
      ).body;
      expect(theirs.rows).toEqual([]);
    });
  });
});
