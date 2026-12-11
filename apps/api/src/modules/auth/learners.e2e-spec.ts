import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { SESSION_COOKIE } from "../../common/decorators";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import {
  createActor,
  createExternal,
  createTestApp,
  setCookie,
  WEB_ORIGIN,
  type TestActor,
} from "../../test-helpers";
import { EXTERNAL_PASSWORD, hashPassword } from "./password-hash";

const MAILPIT_URL = process.env.MAILPIT_URL || "http://localhost:8025";

interface Mail {
  Subject: string;
  Text: string;
}

/** The newest `count` emails to `to`, newest first; waits for them (the sign-up mails after answering). */
async function mailsTo(to: string, count = 1): Promise<Mail[]> {
  for (let i = 0; i < 60; i++) {
    const res = await fetch(
      `${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`,
    );
    const { messages } = (await res.json()) as { messages: { ID: string }[] };
    if (messages.length >= count) {
      return Promise.all(
        messages
          .slice(0, count)
          .map(
            async (m) =>
              (await (
                await fetch(`${MAILPIT_URL}/api/v1/message/${m.ID}`)
              ).json()) as Mail,
          ),
      );
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Fewer than ${count} emails received for ${to}`);
}

const tokenOf = (mail: Mail) =>
  mail.Text.match(/set-password\?token=([\w-]+)/)![1];

/** Sign-up, sign-in, join, switch and the account (docs/specs/grow/public-courses, phase 2; edge cases 3, 4, 6, 8, 9). */
describe("External learners e2e", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let http: ReturnType<typeof request>;
  let adminA: TestActor;
  let adminB: TestActor;
  let employee: TestActor;
  let courseA: string;
  let courseB: string;
  let privateA: string;

  // Public routes count per address: a fresh one per request keeps reruns under the limit.
  const randomIp = () =>
    `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250) + 1).join(".")}`;
  const uniq = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const signup = (courseId: string, body: Record<string, unknown>) =>
    http
      .post(`/api/v1/public/courses/${courseId}/signup`)
      .set("X-Forwarded-For", randomIp())
      .send({ firstName: "Lena", lastName: "Learner", ...body });
  const login = (body: Record<string, unknown>) =>
    http
      .post("/api/v1/auth/login")
      .set("X-Forwarded-For", randomIp())
      .send(body);
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const setInstance = (data: {
    learnerSignupOpen?: boolean;
    externalCapPerOrg?: number;
  }) => prisma.instanceSettings.update({ where: { id: 1 }, data });

  const publicCourse = async (
    admin: TestActor,
    data: { public?: boolean } = {},
  ) => {
    const course = await prisma.course.create({
      data: {
        organizationId: admin.orgId,
        createdById: admin.id,
        title: `Public ${uniq()}`,
        status: "PUBLISHED",
        publishedAt: new Date(),
        public: true,
        ...data,
      },
    });
    const section = await prisma.courseSection.create({
      data: { courseId: course.id, title: "S", position: 0 },
    });
    await prisma.courseStep.create({
      data: {
        courseId: course.id,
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
    return course.id;
  };

  /** A new learner through the whole sign-up: the mail's link sets the password and opens a session in the course's organization. */
  const signUpLearner = async (courseId: string, password: string) => {
    const email = `lena-${uniq()}@mail.com`;
    await signup(courseId, { email, locale: "es" })
      .expect(202)
      .expect({ ok: true });
    const [mail] = await mailsTo(email);
    const res = await http
      .post("/api/v1/auth/set-password")
      .send({ token: tokenOf(mail), password });
    expect(res.status).toBe(200);
    return { email, mail, res };
  };

  beforeAll(async () => {
    app = await createTestApp();
    app.getHttpAdapter().getInstance().set("trust proxy", true);
    prisma = app.get(SystemPrismaService);
    http = request(app.getHttpServer());
    adminA = await createActor(app, "lrn-a", "ADMIN");
    adminB = await createActor(app, "lrn-b", "ADMIN");
    employee = await createActor(app, "lrn-emp", "COLLABORATOR", adminA.orgId);
    await prisma.instanceSettings.update({
      where: { id: 1 },
      data: {
        publicCoursesAllowed: true,
        learnerSignupOpen: true,
        externalCapPerOrg: 1000,
      },
    });
    await prisma.organization.updateMany({
      where: { id: { in: [adminA.orgId, adminB.orgId] } },
      data: { publicCoursesEnabled: true },
    });
    courseA = await publicCourse(adminA);
    courseB = await publicCourse(adminB);
    privateA = await publicCourse(adminA, { public: false });
  });

  afterAll(async () => {
    await prisma.instanceSettings.update({
      where: { id: 1 },
      data: {
        publicCoursesAllowed: false,
        learnerSignupOpen: true,
        externalCapPerOrg: 1000,
      },
    });
    await app.close();
  });

  describe("one account in two organizations", () => {
    const password = "Orchid-harbor-731";
    let email: string;
    let accountId: string;
    let tokenA: string;
    let tokenB: string;

    it("sign-up mails a link that sets the account's password and signs in on the member row", async () => {
      const done = await signUpLearner(courseA, password);
      email = done.email;
      expect(done.mail.Subject).toContain("Confirma tu correo");
      expect(done.mail.Text).toContain(
        `next=${encodeURIComponent(`/grow/courses/${courseA}`)}`,
      );
      const { body } = done.res;
      expect(body.user).toMatchObject({
        isExternal: true,
        email,
        modules: ["GROW"],
        organization: { id: adminA.orgId },
      });
      tokenA = body.accessToken;

      const account = await prisma.learnerAccount.findUniqueOrThrow({
        where: { email },
        include: { members: true },
      });
      accountId = account.id;
      expect(account.passwordHash).toMatch(/^\$2/);
      expect(account.passwordSetAt).not.toBeNull();
      expect(account.members).toHaveLength(1);
      const [member] = account.members;
      expect(member).toMatchObject({
        organizationId: adminA.orgId,
        passwordHash: EXTERNAL_PASSWORD,
        role: "COLLABORATOR",
        externalEmail: email,
        firstName: "Lena",
        locale: "es",
      });
      expect(member.email).toBe(`ext-${member.id}@external.invalid`);
      expect(member.passwordSetAt).not.toBeNull();

      await http
        .post(`/api/v1/grow/courses/${courseA}/enroll`)
        .set(bearer(tokenA))
        .expect((res) => expect(res.status).toBeLessThan(300));
    });

    it("signs in by password afterwards; the internal address never does", async () => {
      const { body } = await login({ email, password }).expect(200);
      expect(body.user.organization.id).toBe(adminA.orgId);
      const internal = (
        await prisma.user.findFirstOrThrow({
          where: { learnerAccountId: accountId },
        })
      ).email;
      await login({ email: internal, password })
        .expect(401)
        .expect((res) => expect(res.body.code).toBe("INVALID_CREDENTIALS"));
      await login({ email, password: "Wrong-password-1" }).expect(401);
    });

    it("joins a public course of a second organization: a second member row and a session there", async () => {
      const { body } = await http
        .post("/api/v1/auth/learner/join")
        .set(bearer(tokenA))
        .send({ courseId: courseB })
        .expect(200);
      expect(body.user.organization.id).toBe(adminB.orgId);
      expect(body.user.isExternal).toBe(true);
      tokenB = body.accessToken;
      const rows = await prisma.user.findMany({
        where: { learnerAccountId: accountId },
      });
      expect(rows.map((r) => r.organizationId).sort()).toEqual(
        [adminA.orgId, adminB.orgId].sort(),
      );
      // The session in A ended.
      await http.get("/api/v1/auth/me").set(bearer(tokenA)).expect(401);
      // Each organization sees only its own member: B's course list knows nothing of A's enrolment.
      const learning = await http
        .get("/api/v1/grow/learning")
        .set(bearer(tokenB))
        .expect(200);
      expect(JSON.stringify(learning.body)).not.toContain(courseA);
    });

    it("lists the account's organizations, the active one flagged, with courses in progress", async () => {
      const { body } = await http
        .get("/api/v1/auth/learner/organizations")
        .set(bearer(tokenB))
        .expect(200);
      expect(body).toHaveLength(2);
      const byId = Object.fromEntries(
        body.map((o: { id: string }) => [o.id, o]),
      );
      expect(byId[adminA.orgId]).toMatchObject({
        active: false,
        inProgress: 1,
        logoUrl: null,
      });
      expect(byId[adminB.orgId]).toMatchObject({ active: true, inProgress: 0 });
    });

    it("switches back to the first organization, like a sign-in", async () => {
      const res = await http
        .post("/api/v1/auth/learner/switch")
        .set(bearer(tokenB))
        .send({ organizationId: adminA.orgId })
        .expect(200);
      expect(res.body.user.organization.id).toBe(adminA.orgId);
      expect(setCookie(res, SESSION_COOKIE)).toBeTruthy();
      expect(res.body.refreshToken).toBeUndefined();
      await http.get("/api/v1/auth/me").set(bearer(tokenB)).expect(401);
      tokenA = res.body.accessToken;
      // Not a member there: nothing to switch to.
      const elsewhere = await createActor(app, "lrn-none", "ADMIN");
      await http
        .post("/api/v1/auth/learner/switch")
        .set(bearer(tokenA))
        .send({ organizationId: elsewhere.orgId })
        .expect(404);
    });

    it("signs in on the organization asked for, else the one used last", async () => {
      const asked = await login({
        email,
        password,
        organizationId: adminB.orgId,
      }).expect(200);
      expect(asked.body.user.organization.id).toBe(adminB.orgId);
      const last = await login({ email, password }).expect(200);
      expect(last.body.user.organization.id).toBe(adminB.orgId);
      tokenB = last.body.accessToken;
    });

    it("PATCH /auth/learner/me copies names and language to every member row", async () => {
      const { body } = await http
        .patch("/api/v1/auth/learner/me")
        .set(bearer(tokenB))
        .send({ firstName: "Lenna", lastName: "Renamed", locale: "en" })
        .expect(200);
      expect(body.user).toMatchObject({
        firstName: "Lenna",
        lastName: "Renamed",
      });
      const account = await prisma.learnerAccount.findUniqueOrThrow({
        where: { id: accountId },
        include: { members: true },
      });
      expect(account).toMatchObject({
        firstName: "Lenna",
        lastName: "Renamed",
        locale: "en",
      });
      for (const m of account.members)
        expect(m).toMatchObject({
          firstName: "Lenna",
          lastName: "Renamed",
          locale: "en",
        });
    });

    it("a removed member row cannot rejoin, nor be switched to", async () => {
      await prisma.user.updateMany({
        where: { learnerAccountId: accountId, organizationId: adminA.orgId },
        data: { isActive: false },
      });
      await http
        .post("/api/v1/auth/learner/join")
        .set(bearer(tokenB))
        .send({ courseId: courseA })
        .expect(403)
        .expect((res) => expect(res.body.code).toBe("EXTERNAL_REMOVED"));
      await http
        .post("/api/v1/auth/learner/switch")
        .set(bearer(tokenB))
        .send({ organizationId: adminA.orgId })
        .expect(404);
      // Sign-in skips the removed row even when asked for it.
      const res = await login({
        email,
        password,
        organizationId: adminA.orgId,
      }).expect(200);
      expect(res.body.user.organization.id).toBe(adminB.orgId);
      await prisma.user.updateMany({
        where: { learnerAccountId: accountId, organizationId: adminA.orgId },
        data: { isActive: true },
      });
    });

    it("forgot password mails the account's address; the reset sets the account's password", async () => {
      await http
        .post("/api/v1/auth/forgot-password")
        .set("X-Forwarded-For", randomIp())
        .send({ email })
        .expect(204);
      // The welcome mail came first.
      const [reset] = await mailsTo(email, 2);
      expect(reset.Text).toContain("set-password?token=");
      const res = await http
        .post("/api/v1/auth/set-password")
        .send({ token: tokenOf(reset), password: "Orchid-harbor-732" })
        .expect(200);
      expect(res.body.user.isExternal).toBe(true);
      await login({ email, password }).expect(401);
      await login({ email, password: "Orchid-harbor-732" }).expect(200);
      const rows = await prisma.user.findMany({
        where: { learnerAccountId: accountId },
      });
      for (const r of rows) expect(r.passwordHash).toBe(EXTERNAL_PASSWORD);
    });

    it("a blocked account cannot sign in or refresh", async () => {
      const signedIn = await login({
        email,
        password: "Orchid-harbor-732",
      }).expect(200);
      const refresh = setCookie(signedIn, SESSION_COOKIE)!;
      await prisma.learnerAccount.update({
        where: { id: accountId },
        data: { blockedAt: new Date() },
      });
      await login({ email, password: "Orchid-harbor-732" })
        .expect(403)
        .expect((res) => expect(res.body.code).toBe("ACCOUNT_INACTIVE"));
      await http
        .post("/api/v1/auth/refresh")
        .set("Origin", WEB_ORIGIN)
        .set("Cookie", `${SESSION_COOKIE}=${refresh}`)
        .expect(401);
      await http
        .get("/api/v1/auth/me")
        .set(bearer(signedIn.body.accessToken))
        .expect(401);
      await http
        .post("/api/v1/auth/forgot-password")
        .set("X-Forwarded-For", randomIp())
        .send({ email })
        .expect(204);
    });
  });

  describe("anti-enumeration (E4)", () => {
    it("an employee's email gets the same 202, no new rows, and a mail to the employee", async () => {
      const { email } = await prisma.user.findUniqueOrThrow({
        where: { id: employee.id },
      });
      await signup(courseA, { email }).expect(202).expect({ ok: true });
      const [mail] = await mailsTo(email);
      expect(mail.Text).toContain("another email");
      expect(await prisma.learnerAccount.count({ where: { email } })).toBe(0);
    });

    it("an existing account's email gets the same 202, no change, and a sign-in mail", async () => {
      const existing = await createExternal(app, adminB.orgId);
      await signup(courseA, { email: existing.email, firstName: "Mallory" })
        .expect(202)
        .expect({ ok: true });
      const [mail] = await mailsTo(existing.email);
      expect(mail.Text).toContain(
        `login?next=${encodeURIComponent(`/c/${courseA}`)}&join=${courseA}`,
      );
      const account = await prisma.learnerAccount.findUniqueOrThrow({
        where: { id: existing.accountId },
        include: { members: true },
      });
      expect(account.firstName).toBe("Learner");
      expect(account.members).toHaveLength(1);
    });

    it("an internal .invalid address is accepted and ignored", async () => {
      const address = `ext-${uniq()}@external.invalid`;
      await signup(courseA, { email: address }).expect(202);
      await new Promise((r) => setTimeout(r, 300));
      expect(
        await prisma.learnerAccount.count({ where: { email: address } }),
      ).toBe(0);
    });

    it("an employee cannot be created, invited or renamed onto a learner account's email", async () => {
      const learner = await createExternal(app, adminB.orgId);
      await http
        .post("/api/v1/org/members")
        .set(adminA.auth)
        .send({
          email: learner.email,
          firstName: "Taken",
          lastName: "Address",
          role: "COLLABORATOR",
        })
        .expect(409)
        .expect((res) => expect(res.body.code).toBe("EMAIL_TAKEN"));
      await http
        .patch(`/api/v1/org/members/${employee.id}`)
        .set(adminA.auth)
        .send({ email: learner.email.toUpperCase() })
        .expect(409)
        .expect((res) => expect(res.body.code).toBe("EMAIL_TAKEN"));
      expect(await prisma.user.count({ where: { email: learner.email } })).toBe(
        0,
      );
    });
  });

  describe("when nobody new may join (E5, E7, E9)", () => {
    const email = () => `closed-${uniq()}@mail.com`;

    it("a course that is not public answers 404", async () => {
      await signup(privateA, { email: email() }).expect(404);
    });

    it("instance sign-up closed, organization paused, or the cap reached: 403", async () => {
      await setInstance({ learnerSignupOpen: false });
      await signup(courseA, { email: email() })
        .expect(403)
        .expect((res) => expect(res.body.code).toBe("LEARNER_SIGNUP_CLOSED"));
      await setInstance({ learnerSignupOpen: true });

      await prisma.organization.update({
        where: { id: adminA.orgId },
        data: { externalSignupPaused: true },
      });
      await signup(courseA, { email: email() })
        .expect(403)
        .expect((res) => expect(res.body.code).toBe("LEARNER_SIGNUP_CLOSED"));
      await prisma.organization.update({
        where: { id: adminA.orgId },
        data: { externalSignupPaused: false },
      });

      // Only confirmed accounts count: an unconfirmed sign-up takes no place.
      const unconfirmed = await createExternal(app, adminA.orgId);
      await prisma.learnerAccount.update({
        where: { id: unconfirmed.accountId },
        data: { passwordHash: null, passwordSetAt: null },
      });
      const externals = await prisma.user.count({
        where: {
          organizationId: adminA.orgId,
          learnerAccount: { passwordHash: { not: null } },
        },
      });
      await setInstance({ externalCapPerOrg: externals + 1 });
      await signup(courseA, { email: email() }).expect(202);
      await setInstance({ externalCapPerOrg: externals });
      await signup(courseA, { email: email() })
        .expect(403)
        .expect((res) => expect(res.body.code).toBe("EXTERNAL_CAP_REACHED"));
      // A learner of another organization cannot join either; those already in keep their place.
      const outsider = await createExternal(app, adminB.orgId);
      await http
        .post("/api/v1/auth/learner/join")
        .set(outsider.auth)
        .send({ courseId: courseA })
        .expect(403)
        .expect((res) => expect(res.body.code).toBe("EXTERNAL_CAP_REACHED"));
      await setInstance({ externalCapPerOrg: 1000 });
    });

    it("a learner account with no active member row cannot sign in", async () => {
      const lonely = await createExternal(app, adminB.orgId);
      await prisma.learnerAccount.update({
        where: { id: lonely.accountId },
        data: { passwordHash: await hashPassword("Lonely-password-1", 4) },
      });
      await prisma.user.update({
        where: { id: lonely.id },
        data: { isActive: false },
      });
      await login({ email: lonely.email, password: "Lonely-password-1" })
        .expect(403)
        .expect((res) => expect(res.body.code).toBe("LEARNER_NO_ORGANIZATION"));
    });
  });

  describe("employees", () => {
    it("cannot use the learner routes (they use another email)", async () => {
      await http
        .post("/api/v1/auth/learner/join")
        .set(employee.auth)
        .send({ courseId: courseB })
        .expect(403)
        .expect((res) => expect(res.body.code).toBe("EXTERNAL_ONLY"));
      await http
        .get("/api/v1/auth/learner/organizations")
        .set(employee.auth)
        .expect(403)
        .expect((res) => expect(res.body.code).toBe("EXTERNAL_ONLY"));
    });
  });
});
