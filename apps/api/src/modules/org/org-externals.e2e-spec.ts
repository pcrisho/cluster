import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import {
  createActor,
  createExternal,
  createTestApp,
  type TestActor,
  type TestExternal,
} from "../../test-helpers";

/** An organization's external learners: list and remove (docs/specs/grow/public-courses E10, edge case 8). */
describe("Organization externals e2e", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let http: ReturnType<typeof request>;
  let adminA: TestActor;
  let adminB: TestActor;
  let employee: TestActor;
  let external: TestExternal;
  let sameInB: TestExternal;
  let courseA: string;

  type Item = {
    id: string;
    name: string;
    email: string;
    createdAt: string;
    active: boolean;
  };
  type Page = { items: Item[]; total: number; page: number; pageSize: number };

  const list = async (who: TestActor, query = "") =>
    (await http.get(`/api/v1/org/externals${query}`).set(who.auth).expect(200))
      .body as Page;
  const remove = (who: TestActor, userId: string) =>
    http.delete(`/api/v1/org/externals/${userId}`).set(who.auth);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(SystemPrismaService);
    http = request(app.getHttpServer());
    adminA = await createActor(app, "ox-a", "ADMIN");
    adminB = await createActor(app, "ox-b", "ADMIN");
    employee = await createActor(app, "ox-emp", "COLLABORATOR", adminA.orgId);
    external = await createExternal(app, adminA.orgId);
    sameInB = await createExternal(app, adminB.orgId, {
      accountId: external.accountId,
    });
    // A public course of A, for the rejoin check.
    await prisma.instanceSettings.update({
      where: { id: 1 },
      data: { publicCoursesAllowed: true, learnerSignupOpen: true },
    });
    await prisma.organization.update({
      where: { id: adminA.orgId },
      data: { publicCoursesEnabled: true },
    });
    courseA = (
      await prisma.course.create({
        data: {
          organizationId: adminA.orgId,
          createdById: adminA.id,
          title: "Public in A",
          status: "PUBLISHED",
          publishedAt: new Date(),
          public: true,
        },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.instanceSettings.update({
      where: { id: 1 },
      data: { publicCoursesAllowed: false },
    });
    await app?.close();
  });

  it("lists only this organization's externals with their real address; search never sees the internal one", async () => {
    const a = await list(adminA);
    expect(a).toMatchObject({ total: 1, page: 1, pageSize: 20 });
    expect(a.items).toEqual([
      expect.objectContaining({
        id: external.id,
        email: external.email,
        active: true,
      }),
    ]);
    expect((await list(adminB)).items.map((i) => i.id)).toEqual([sameInB.id]);
    expect(
      (await list(adminA, `?q=${encodeURIComponent(external.email)}`)).total,
    ).toBe(1);
    expect((await list(adminA, "?q=external.invalid")).total).toBe(0);
    expect((await list(adminA, "?q=ox-emp")).total).toBe(0);
  });

  it("another organization's external, an employee or an unknown id is 404", async () => {
    for (const [who, id] of [
      [adminB, external.id],
      [adminA, sameInB.id],
      [adminA, employee.id],
      [adminA, "00000000-0000-4000-8000-000000000000"],
    ] as const)
      await remove(who, id)
        .expect(404)
        .expect((res) => expect(res.body.code).toBe("EXTERNAL_NOT_FOUND"));
    const rows = await prisma.user.findMany({
      where: { id: { in: [external.id, sameInB.id, employee.id] } },
    });
    expect(rows.every((u) => u.isActive)).toBe(true);
  });

  it("a COLLABORATOR and an external are refused", async () => {
    await http.get("/api/v1/org/externals").set(employee.auth).expect(403);
    await remove(employee, external.id).expect(403);
    await http
      .get("/api/v1/org/externals")
      .set(sameInB.auth)
      .expect(403)
      .expect((res) => expect(res.body.code).toBe("EXTERNAL_NOT_ALLOWED"));
    await remove(sameInB, sameInB.id).expect(403);
  });

  it("removing ends the member row's sessions, keeps the account's other organizations and blocks rejoining", async () => {
    await remove(adminA, external.id).expect(204);

    const row = await prisma.user.findUniqueOrThrow({
      where: { id: external.id },
      include: { authSessions: true },
    });
    expect(row.isActive).toBe(false);
    expect(row.authSessions.length).toBeGreaterThan(0);
    for (const s of row.authSessions) {
      expect(s.revokedAt).not.toBeNull();
      expect(s.revokeReason).toBe("DEACTIVATED");
    }
    await http.get("/api/v1/auth/me").set(external.auth).expect(401);
    const [entry] = await prisma.auditLog.findMany({
      where: { action: "User.UPDATE", entityId: external.id },
    });
    expect(entry).toMatchObject({
      actorId: adminA.id,
      organizationId: adminA.orgId,
      oldValues: { isActive: true },
      newValues: { isActive: false },
    });
    expect((await list(adminA)).items[0]).toMatchObject({
      id: external.id,
      active: false,
    });

    // The same account in B still works, but cannot come back to A.
    await http.get("/api/v1/auth/me").set(sameInB.auth).expect(200);
    await http
      .post("/api/v1/auth/learner/join")
      .set(sameInB.auth)
      .send({ courseId: courseA })
      .expect(403)
      .expect((res) => expect(res.body.code).toBe("EXTERNAL_REMOVED"));

    // Removing again is harmless and writes no second row.
    await remove(adminA, external.id).expect(204);
    expect(
      await prisma.auditLog.count({
        where: { action: "User.UPDATE", entityId: external.id },
      }),
    ).toBe(1);
  });
});
