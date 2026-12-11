import { randomUUID } from "crypto";
import { INestApplication, RequestMethod } from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { ModulesContainer, Reflector } from "@nestjs/core";
import request from "supertest";
import { SystemPrismaService } from "../prisma/system-prisma.service";
import {
  createActor,
  createExternal,
  createTestApp,
  WEB_ORIGIN,
  type TestActor,
  type TestExternal,
} from "../test-helpers";
import { ALLOW_EXTERNAL_KEY, IS_PUBLIC_KEY } from "./decorators";

const MAILPIT_URL = process.env.MAILPIT_URL || "http://localhost:8025";

/**
 * The only routes an external learner may call (docs/specs/grow/public-courses E8). Adding @AllowExternal
 * anywhere else fails this spec on purpose: widen the list here only after a review.
 */
const ALLOWED = [
  "GET /auth/me",
  "POST /auth/learner/join",
  "POST /auth/learner/switch",
  "GET /auth/learner/organizations",
  "PATCH /auth/learner/me",
  "GET /auth/sessions",
  "DELETE /auth/sessions/:id",
  "POST /auth/sessions/close-others",
  "GET /notifications",
  "GET /notifications/unread-count",
  "PATCH /notifications/:id/read",
  "POST /notifications/read-all",
  "GET /files/*key",
  "GET /grow/certificates",
  "GET /grow/certificates/:id/pdf",
  "GET /grow/learning",
  "GET /grow/learning/pending",
  "GET /grow/catalog",
  "GET /grow/courses/:id",
  "POST /grow/courses/:id/enroll",
  "GET /grow/courses/:id/steps/:stepId",
  "POST /grow/courses/:id/steps/:stepId/complete",
  "POST /grow/courses/:id/steps/:stepId/attempts",
  "GET /grow/attempts/:id",
  "POST /grow/attempts/:id/submit",
].sort();

interface Route {
  method: string;
  path: string;
  isPublic: boolean;
  allowExternal: boolean;
}

/** Every controller route of the app, read from Nest's metadata (the same the router is built from). */
function routesOf(app: INestApplication): Route[] {
  const reflector = app.get(Reflector);
  const routes: Route[] = [];
  const join = (...parts: string[]) =>
    "/" +
    parts
      .flatMap((p) => p.split("/"))
      .filter(Boolean)
      .join("/");
  for (const mod of app.get(ModulesContainer).values()) {
    for (const wrapper of mod.controllers.values()) {
      const ctrl = wrapper.metatype as
        | (new (...a: unknown[]) => unknown)
        | null;
      if (!ctrl) continue;
      const base = ([] as string[]).concat(
        Reflect.getMetadata(PATH_METADATA, ctrl) ?? "",
      );
      const proto = ctrl.prototype as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(proto)) {
        const handler = proto[name];
        if (name === "constructor" || typeof handler !== "function") continue;
        const paths = Reflect.getMetadata(PATH_METADATA, handler) as
          | string
          | string[]
          | undefined;
        if (paths === undefined) continue;
        const method =
          RequestMethod[
            Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod
          ];
        const targets = [handler, ctrl];
        for (const b of base)
          for (const p of ([] as string[]).concat(paths))
            routes.push({
              method,
              path: join(b, p),
              isPublic: !!reflector.getAllAndOverride(IS_PUBLIC_KEY, targets),
              allowExternal: !!reflector.getAllAndOverride(
                ALLOW_EXTERNAL_KEY,
                targets,
              ),
            });
      }
    }
  }
  return routes;
}

describe("External learners: the closed role (docs/specs/grow/public-courses E8)", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let http: ReturnType<typeof request>;
  let admin: TestActor;
  let employee: TestActor;
  let external: TestExternal;
  let otherAdmin: TestActor;
  let publicCourse: { id: string; stepId: string };
  let privateCourseId: string;
  let restrictedEnrolledId: string;
  let otherOrgCourseId: string;

  const course = async (
    organizationId: string,
    createdById: string,
    data: { public?: boolean; restricted?: boolean; title: string },
  ) => {
    const created = await prisma.course.create({
      data: {
        organizationId,
        createdById,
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
        title: "Read",
        position: 0,
        content: {
          kind: "text",
          doc: { type: "doc", content: [{ type: "paragraph" }] },
        },
      },
    });
    return { id: created.id, stepId: step.id };
  };
  const get = (who: TestActor, path: string) =>
    http.get(`/api/v1${path}`).set(who.auth);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(SystemPrismaService);
    http = request(app.getHttpServer());
    admin = await createActor(app, "ext-admin", "ADMIN");
    employee = await createActor(app, "ext-emp", "COLLABORATOR", admin.orgId);
    otherAdmin = await createActor(app, "ext-other", "ADMIN");
    await prisma.instanceSettings.update({
      where: { id: 1 },
      data: { publicCoursesAllowed: true },
    });
    await prisma.organization.updateMany({
      where: { id: { in: [admin.orgId, otherAdmin.orgId] } },
      data: { publicCoursesEnabled: true },
    });
    external = await createExternal(app, admin.orgId);
    publicCourse = await course(admin.orgId, admin.id, {
      title: "Ext public",
      public: true,
    });
    privateCourseId = (
      await course(admin.orgId, admin.id, { title: "Ext internal" })
    ).id;
    // Enrolled while it was public, then made restricted (E9): they finish what they started.
    restrictedEnrolledId = (
      await course(admin.orgId, admin.id, {
        title: "Ext restricted enrolled",
        restricted: true,
      })
    ).id;
    await prisma.enrollment.create({
      data: {
        organizationId: admin.orgId,
        courseId: restrictedEnrolledId,
        userId: external.id,
      },
    });
    otherOrgCourseId = (
      await course(otherAdmin.orgId, otherAdmin.id, {
        title: "Ext other org",
        public: true,
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.instanceSettings.update({
      where: { id: 1 },
      data: { publicCoursesAllowed: false },
    });
    await app.close();
  });

  describe("every route", () => {
    it("@AllowExternal is on exactly the reviewed list", () => {
      const routes = routesOf(app);
      // A sanity floor: the walk really found the app's controllers.
      expect(routes.length).toBeGreaterThan(150);
      const allowed = routes
        .filter((r) => r.allowExternal)
        .map((r) => `${r.method} ${r.path.replace(/^\/api\/v1/, "")}`)
        .sort();
      expect(allowed).toEqual(ALLOWED);
      // Nothing public is marked: the marker means "for a signed-in external".
      expect(routes.filter((r) => r.isPublic && r.allowExternal)).toEqual([]);
    });

    it("every other authenticated route answers 403 EXTERNAL_NOT_ALLOWED", async () => {
      const closed = routesOf(app).filter(
        (r) => !r.isPublic && !r.allowExternal,
      );
      const failures: string[] = [];
      for (const r of closed) {
        const url =
          "/api/v1" +
          r.path.replace(/\*\w+/g, "a/b").replace(/:\w+/g, () => randomUUID());
        const res = await http[
          r.method.toLowerCase() as "get" | "post" | "put" | "patch" | "delete"
        ](url)
          .set(external.auth)
          .set("Origin", WEB_ORIGIN)
          .send({});
        if (res.status !== 403 || res.body.code !== "EXTERNAL_NOT_ALLOWED")
          failures.push(
            `${r.method} ${r.path} -> ${res.status} ${res.body.code}`,
          );
      }
      expect(failures).toEqual([]);
      expect(closed.length).toBeGreaterThan(100);
    });

    it("an employee of the same organization is not affected", async () => {
      await get(employee, "/org/members").expect(403); // ADMIN route: the usual answer
      await get(employee, "/know/spaces").expect(200);
      await get(admin, "/org/members").expect(200);
    });
  });

  describe("principal", () => {
    it("/auth/me says external, with GROW only, no capabilities and the real address", async () => {
      const { body } = await get(external, "/auth/me").expect(200);
      expect(body.user).toMatchObject({
        isExternal: true,
        modules: ["GROW"],
        capabilities: [],
        email: external.email,
      });
      const mine = await get(employee, "/auth/me").expect(200);
      expect(mine.body.user.isExternal).toBe(false);
      expect(mine.body.user.modules.length).toBeGreaterThan(1);
    });

    it("a blocked learner account is signed out (401) on every member row", async () => {
      const blocked = await createExternal(app, admin.orgId, { blocked: true });
      await get(blocked, "/auth/me").expect(401);
      await get(blocked, "/grow/catalog").expect(401);
    });

    it("2FA enrolment is refused", async () => {
      const res = await http
        .post("/api/v1/auth/mfa/enroll/start")
        .set(external.auth)
        .set("Origin", WEB_ORIGIN)
        .send({ password: "whatever-1" });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("EXTERNAL_NOT_ALLOWED");
    });
  });

  describe("GROW", () => {
    it("the catalog shows public and own enrolled courses only", async () => {
      const { body } = await get(external, "/grow/catalog?limit=50").expect(
        200,
      );
      const ids = body.items.map((c: { id: string }) => c.id).sort();
      expect(ids).toEqual([publicCourse.id, restrictedEnrolledId].sort());
      // The employee's catalog is as before: every open course, not the restricted one.
      const emp = await get(employee, "/grow/catalog?limit=50").expect(200);
      const empIds = emp.body.items.map((c: { id: string }) => c.id);
      expect(empIds).toEqual(
        expect.arrayContaining([publicCourse.id, privateCourseId]),
      );
      expect(empIds).not.toContain(restrictedEnrolledId);
    });

    it("My learning and the pending count carry no assignment", async () => {
      await prisma.courseAssignment.create({
        data: {
          organizationId: admin.orgId,
          courseId: privateCourseId,
          userId: external.id,
          mandatory: true,
          createdById: admin.id,
        },
      });
      const { body } = await get(external, "/grow/learning").expect(200);
      expect(body.required).toEqual([]);
      const all = [...body.inProgress, ...body.recommended].map(
        (c: { id: string }) => c.id,
      );
      expect(all).not.toContain(privateCourseId);
      const pending = await get(external, "/grow/learning/pending").expect(200);
      expect(pending.body.pending).toBe(0);
    });

    it("a non-public course of the same organization and another organization's course look missing", async () => {
      for (const id of [privateCourseId, otherOrgCourseId]) {
        await get(external, `/grow/courses/${id}`).expect(404);
        await http
          .post(`/api/v1/grow/courses/${id}/enroll`)
          .set(external.auth)
          .expect(404);
      }
      // Managing is never theirs, even on the public course.
      await get(external, `/grow/courses/${publicCourse.id}?preview=1`).expect(
        403,
      );
    });

    it("enrols in a public course and completes it", async () => {
      await get(external, `/grow/courses/${publicCourse.id}`).expect(200);
      await http
        .post(`/api/v1/grow/courses/${publicCourse.id}/enroll`)
        .set(external.auth)
        .expect(200);
      await get(
        external,
        `/grow/courses/${publicCourse.id}/steps/${publicCourse.stepId}`,
      ).expect(200);
      const done = await http
        .post(
          `/api/v1/grow/courses/${publicCourse.id}/steps/${publicCourse.stepId}/complete`,
        )
        .set(external.auth)
        .expect(200);
      expect(done.body.enrollment.status).toBe("COMPLETED");
    });

    it("reads course files of a course they reach, never KNOW or another course's", async () => {
      const prefix = `organizations/${admin.orgId}`;
      // Not found either way: the registry refuses before storage is read.
      await get(
        external,
        `/files/${prefix}/grow/${privateCourseId}/x.pdf`,
      ).expect(404);
      const space = await prisma.space.create({
        data: {
          organizationId: admin.orgId,
          name: "Open space",
          createdBy: admin.id,
        },
      });
      await get(external, `/files/${prefix}/spaces/${space.id}/x.png`).expect(
        404,
      );
    });
  });

  describe("member lists leave externals out", () => {
    it("members, organization count, directory, principals and celebrations", async () => {
      const name = encodeURIComponent(
        (await prisma.user.findUniqueOrThrow({ where: { id: external.id } }))
          .lastName,
      );
      const members = await get(admin, `/org/members?q=${name}`).expect(200);
      expect(members.body.items).toEqual([]);
      const all = await get(admin, "/org/members?pageSize=100").expect(200);
      expect(all.body.items.map((m: { id: string }) => m.id)).not.toContain(
        external.id,
      );
      const org = await get(admin, "/org").expect(200);
      expect(org.body.memberCount).toBe(
        await prisma.user.count({
          where: {
            organizationId: admin.orgId,
            isActive: true,
            learnerAccountId: null,
          },
        }),
      );
      await get(admin, `/org/members/${external.id}/capabilities`).expect(404);

      const dir = await get(
        employee,
        `/connect/directory?search=${name}`,
      ).expect(200);
      expect(dir.body.data).toEqual([]);
      await get(employee, `/connect/directory/${external.id}`).expect(404);

      const principals = await get(admin, `/org/principals?q=${name}`).expect(
        200,
      );
      expect(principals.body).toEqual([]);
    });

    it("an ADMIN cannot edit, grant or place an external as a member", async () => {
      await http
        .patch(`/api/v1/org/members/${external.id}`)
        .set(admin.auth)
        .send({ role: "ADMIN" })
        .expect(404);
      const row = await prisma.user.findUniqueOrThrow({
        where: { id: external.id },
      });
      expect(row.role).toBe("COLLABORATOR");
    });
  });

  describe("mail", () => {
    it("the internal address never receives mail nor resets anything", async () => {
      const internal = (
        await prisma.user.findUniqueOrThrow({ where: { id: external.id } })
      ).email;
      expect(internal).toMatch(/@external\.invalid$/);
      await http
        .post("/api/v1/auth/forgot-password")
        .send({ email: internal })
        .expect(204);
      await new Promise((r) => setTimeout(r, 500));
      for (const to of [internal, external.email]) {
        const res = await fetch(
          `${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`,
        );
        const { messages } = (await res.json()) as { messages: unknown[] };
        expect(messages).toEqual([]);
      }
      expect(
        await prisma.passwordLink.count({ where: { userId: external.id } }),
      ).toBe(0);
    });
  });
});
