import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { hashPassword } from "../auth/password-hash";
import {
  createActor,
  createExternal,
  createTestApp,
  type TestActor,
  type TestExternal,
} from "../../test-helpers";

/** Learner accounts for the superadmin: list, search, block and unblock (docs/specs/grow/public-courses E10, edge case 8). */
describe("Instance learners e2e", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let http: ReturnType<typeof request>;
  let superadmin: TestActor;
  let adminA: TestActor;
  let adminB: TestActor;
  let inA: TestExternal;
  let inB: TestExternal;
  const password = "Granite-meadow-482";
  const tag = `zq${Date.now().toString(36)}`;

  type Learner = {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    createdAt: string;
    lastSignInAt: string | null;
    blockedAt: string | null;
    organizations: { id: string; name: string; active: boolean }[];
  };
  type Page = {
    items: Learner[];
    total: number;
    page: number;
    pageSize: number;
  };

  const randomIp = () =>
    `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250) + 1).join(".")}`;
  const list = async (query: string, who: TestActor = superadmin) =>
    (
      await http
        .get(`/api/v1/instance/learners${query}`)
        .set(who.auth)
        .expect(200)
    ).body as Page;
  const login = () =>
    http
      .post("/api/v1/auth/login")
      .set("X-Forwarded-For", randomIp())
      .send({ email: inA.email, password });
  const auditOf = (action: string) =>
    prisma.auditLog.findMany({
      where: { action, entityId: inA.accountId },
    });

  beforeAll(async () => {
    app = await createTestApp();
    app.getHttpAdapter().getInstance().set("trust proxy", true);
    prisma = app.get(SystemPrismaService);
    http = request(app.getHttpServer());
    superadmin = await createActor(app, "il-super", "ADMIN");
    await prisma.user.update({
      where: { id: superadmin.id },
      data: { isSuperAdmin: true },
    });
    adminA = await createActor(app, "il-a", "ADMIN");
    adminB = await createActor(app, "il-b", "ADMIN");
    // One account, a member row in each organization.
    inA = await createExternal(app, adminA.orgId);
    inB = await createExternal(app, adminB.orgId, { accountId: inA.accountId });
    await prisma.learnerAccount.update({
      where: { id: inA.accountId },
      data: {
        lastName: `${tag} Main`,
        passwordHash: await hashPassword(password, 4),
      },
    });
    // 21 more with the tag: two pages.
    await prisma.learnerAccount.createMany({
      data: Array.from({ length: 21 }, (_, i) => ({
        email: `${tag}-${i}@mail.com`,
        firstName: "Bulk",
        lastName: `${tag} ${i}`,
      })),
    });
  });

  afterAll(async () => app?.close());

  it("lists an account with its organizations and last sign-in; search by email or name words", async () => {
    const byEmail = await list(`?q=${encodeURIComponent(inA.email)}`);
    expect(byEmail.total).toBe(1);
    expect(byEmail.items[0]).toMatchObject({
      id: inA.accountId,
      email: inA.email,
      lastName: `${tag} Main`,
      blockedAt: null,
    });
    // createExternal opened a session on each row.
    expect(byEmail.items[0].lastSignInAt).not.toBeNull();
    expect(
      byEmail.items[0].organizations.map((o) => [o.id, o.active]).sort(),
    ).toEqual(
      [
        [adminA.orgId, true],
        [adminB.orgId, true],
      ].sort(),
    );
    // Every word must match, in any field.
    const both = await list(`?q=${encodeURIComponent(`${tag} main`)}`);
    expect(both.items.map((l) => l.id)).toEqual([inA.accountId]);
    // A removed member row shows as inactive.
    await prisma.user.update({
      where: { id: inA.id },
      data: { isActive: false },
    });
    expect(
      (
        await list(`?q=${encodeURIComponent(inA.email)}`)
      ).items[0].organizations.find((o) => o.id === adminA.orgId)!.active,
    ).toBe(false);
    await prisma.user.update({
      where: { id: inA.id },
      data: { isActive: true },
    });
  });

  it("pages by 20", async () => {
    const first = await list(`?q=${tag}`);
    expect(first).toMatchObject({ total: 22, page: 1, pageSize: 20 });
    expect(first.items).toHaveLength(20);
    const second = await list(`?q=${tag}&page=2`);
    expect(second.items).toHaveLength(2);
    expect(
      new Set([...first.items, ...second.items].map((l) => l.id)).size,
    ).toBe(22);
    const accountless = second.items
      .concat(first.items)
      .find((l) => l.email === `${tag}-0@mail.com`)!;
    expect(accountless).toMatchObject({
      lastSignInAt: null,
      organizations: [],
    });
  });

  it("block ends every session of every member row and refuses sign-in; unblock lets the person in again", async () => {
    await login().expect(200);
    const blocked = await http
      .post(`/api/v1/instance/learners/${inA.accountId}/block`)
      .set(superadmin.auth)
      .expect(200);
    expect(blocked.body.blockedAt).not.toBeNull();

    // Revoked, not only refused by the principal check.
    const sessions = await prisma.authSession.findMany({
      where: { userId: { in: [inA.id, inB.id] } },
    });
    expect(sessions.length).toBeGreaterThanOrEqual(3);
    for (const s of sessions) {
      expect(s.revokedAt).not.toBeNull();
      expect(s.revokeReason).toBe("DEACTIVATED");
    }
    await http.get("/api/v1/auth/me").set(inA.auth).expect(401);
    await http.get("/api/v1/auth/me").set(inB.auth).expect(401);
    await login()
      .expect(403)
      .expect((res) => expect(res.body.code).toBe("ACCOUNT_INACTIVE"));

    const [block] = await auditOf("LearnerAccount.BLOCK");
    expect(block).toMatchObject({
      actorId: superadmin.id,
      organizationId: null,
      entityType: "LearnerAccount",
    });

    const unblocked = await http
      .post(`/api/v1/instance/learners/${inA.accountId}/unblock`)
      .set(superadmin.auth)
      .expect(200);
    expect(unblocked.body.blockedAt).toBeNull();
    await login().expect(200);
    expect(await auditOf("LearnerAccount.UNBLOCK")).toHaveLength(1);
    // Unblocking again changes nothing and writes no second row.
    await http
      .post(`/api/v1/instance/learners/${inA.accountId}/unblock`)
      .set(superadmin.auth)
      .expect(200);
    expect(await auditOf("LearnerAccount.UNBLOCK")).toHaveLength(1);
  });

  it("an unknown account is 404; a bad id is 400", async () => {
    await http
      .post(
        "/api/v1/instance/learners/00000000-0000-4000-8000-000000000000/block",
      )
      .set(superadmin.auth)
      .expect(404)
      .expect((res) => expect(res.body.code).toBe("LEARNER_NOT_FOUND"));
    await http
      .post("/api/v1/instance/learners/nope/block")
      .set(superadmin.auth)
      .expect(400);
  });

  it("only the superadmin: an organization ADMIN and an external are refused", async () => {
    const external = await createExternal(app, adminA.orgId);
    for (const who of [adminA, external]) {
      await http.get("/api/v1/instance/learners").set(who.auth).expect(403);
      await http
        .post(`/api/v1/instance/learners/${inA.accountId}/block`)
        .set(who.auth)
        .expect(403);
    }
    const account = await prisma.learnerAccount.findUniqueOrThrow({
      where: { id: inA.accountId },
    });
    expect(account.blockedAt).toBeNull();
  });
});
