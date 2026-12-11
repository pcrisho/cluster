import { INestApplication } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import sharp from "sharp";
import request from "supertest";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { publicLogoKey } from "../org/public-logo";
import { StorageService } from "../storage/storage.service";
import { createActor, createTestApp, type TestActor } from "../../test-helpers";

/** Public course preview and public logo (docs/specs/grow/public-courses, phase 1; edge cases 1, 10, 11). */
describe("GROW public courses e2e", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let http: ReturnType<typeof request>;
  let superadmin: TestActor;
  let admin: TestActor;
  let member: TestActor;
  let otherAdmin: TestActor;

  const setInstance = (data: Prisma.InstanceSettingsUpdateInput) =>
    prisma.instanceSettings.update({ where: { id: 1 }, data });
  const setOrg = (data: Prisma.OrganizationUpdateInput) =>
    prisma.organization.update({ where: { id: admin.orgId }, data });
  // Public routes count per address: a fresh one per run keeps a rerun inside the window under the limit.
  const randomIp = () =>
    `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250) + 1).join(".")}`;
  const runIp = randomIp();
  const preview = (id: string, ip = runIp) =>
    http.get(`/api/v1/public/courses/${id}`).set("X-Forwarded-For", ip);
  const logo = (orgId = admin.orgId) =>
    http
      .get(`/api/v1/public/organizations/${orgId}/logo`)
      .set("X-Forwarded-For", runIp)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => done(null, Buffer.concat(chunks)));
      });

  /** A public, published course with a lesson, a video lesson and a quiz. */
  const course = async (
    data: Partial<Prisma.CourseUncheckedCreateInput> = {},
  ) => {
    const created = await prisma.course.create({
      data: {
        organizationId: admin.orgId,
        title: "Public course",
        description: "About it",
        createdById: admin.id,
        status: "PUBLISHED",
        publishedAt: new Date(),
        public: true,
        ...data,
      },
    });
    const section = await prisma.courseSection.create({
      data: { courseId: created.id, title: "Basics", position: 0 },
    });
    await prisma.courseStep.createMany({
      data: [
        {
          courseId: created.id,
          sectionId: section.id,
          type: "LESSON",
          title: "Read me",
          position: 0,
          durationMinutes: 5,
          content: {
            kind: "text",
            doc: {
              type: "doc",
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: "SECRET BODY" }],
                },
              ],
            },
          },
        },
        {
          courseId: created.id,
          sectionId: section.id,
          type: "LESSON",
          title: "Watch me",
          position: 1,
          required: false,
          content: {
            kind: "video",
            video: {
              key: `organizations/${admin.orgId}/grow/${created.id}/secret.mp4`,
              name: "v.mp4",
              size: 1,
              mime: "video/mp4",
            },
          },
        },
        {
          courseId: created.id,
          sectionId: section.id,
          type: "QUIZ",
          title: "Check",
          position: 2,
          durationMinutes: 10,
          content: {
            passScore: 70,
            bankSize: 2,
            shuffle: false,
            showCorrectAnswers: false,
            questions: ["a", "b", "c"].map((id) => ({
              id,
              type: "single",
              prompt: "SECRET PROMPT",
              points: 1,
              options: [{ id: "x", text: "x" }],
              correct: ["x"],
            })),
          },
        },
      ],
    });
    return created.id;
  };

  const uploadLogo = async (
    bytes: Buffer,
    filename: string,
    contentType: string,
  ) => {
    const res = await http
      .post("/api/v1/files/images")
      .set(admin.auth)
      .attach("file", bytes, { filename, contentType })
      .expect(201);
    return res.body.key as string;
  };

  beforeAll(async () => {
    app = await createTestApp();
    app.getHttpAdapter().getInstance().set("trust proxy", true);
    prisma = app.get(SystemPrismaService);
    http = request(app.getHttpServer());
    superadmin = await createActor(app, "pc-super", "ADMIN");
    await prisma.user.update({
      where: { id: superadmin.id },
      data: { isSuperAdmin: true },
    });
    admin = await createActor(app, "pc-admin", "ADMIN");
    member = await createActor(app, "pc-member", "COLLABORATOR", admin.orgId);
    otherAdmin = await createActor(app, "pc-other", "ADMIN");
    await setInstance({ publicCoursesAllowed: true, learnerSignupOpen: true });
    await setOrg({ publicCoursesEnabled: true });
  });

  afterAll(async () => {
    await setInstance({
      publicCoursesAllowed: false,
      learnerSignupOpen: true,
      externalCapPerOrg: 1000,
    });
    await app.close();
  });

  describe("switches", () => {
    it("the superadmin sets the instance switches, audited, and reads them back", async () => {
      await setInstance({ publicCoursesAllowed: false });
      await http
        .patch("/api/v1/instance/settings")
        .set(superadmin.auth)
        .send({
          publicCoursesAllowed: true,
          learnerSignupOpen: false,
          externalCapPerOrg: 50,
        })
        .expect(200);
      const read = await http
        .get("/api/v1/instance/settings")
        .set(superadmin.auth)
        .expect(200);
      expect(read.body).toMatchObject({
        publicCoursesAllowed: true,
        learnerSignupOpen: false,
        externalCapPerOrg: 50,
      });
      const [row] = await prisma.auditLog.findMany({
        where: { action: "InstanceSettings.SET_PUBLIC_COURSES" },
        orderBy: { createdAt: "desc" },
        take: 1,
      });
      expect(row.newValues).toEqual({
        publicCoursesAllowed: true,
        learnerSignupOpen: false,
        externalCapPerOrg: 50,
      });
      await http
        .patch("/api/v1/instance/settings")
        .set(admin.auth)
        .send({ publicCoursesAllowed: false })
        .expect(403);
      await setInstance({ learnerSignupOpen: true, externalCapPerOrg: 1000 });
    });

    it("an ADMIN sets the organization switches (audited); a COLLABORATOR cannot", async () => {
      await http
        .patch("/api/v1/org")
        .set(admin.auth)
        .send({ publicCoursesEnabled: true, externalSignupPaused: true })
        .expect(200);
      const read = await http.get("/api/v1/org").set(admin.auth).expect(200);
      expect(read.body).toMatchObject({
        publicCoursesEnabled: true,
        externalSignupPaused: true,
        publicCoursesAllowed: true,
      });
      const [row] = await prisma.auditLog.findMany({
        where: { action: "Organization.UPDATE", organizationId: admin.orgId },
        orderBy: { createdAt: "desc" },
        take: 1,
      });
      expect(row.newValues).toMatchObject({ externalSignupPaused: true });
      await http
        .patch("/api/v1/org")
        .set(member.auth)
        .send({ publicCoursesEnabled: false })
        .expect(403);
      await setOrg({ externalSignupPaused: false });
    });

    it("an organization cannot turn public courses on while the instance does not allow them", async () => {
      await setInstance({ publicCoursesAllowed: false });
      await setOrg({ publicCoursesEnabled: false });
      const res = await http
        .patch("/api/v1/org")
        .set(admin.auth)
        .send({ publicCoursesEnabled: true })
        .expect(403);
      expect(res.body.code).toBe("PUBLIC_COURSES_NOT_ALLOWED");
      await setInstance({ publicCoursesAllowed: true });
      await setOrg({ publicCoursesEnabled: true });
    });

    it("a manager makes a course public; restricted refuses it and turns it off", async () => {
      const id = await course({ public: false });
      const res = await http
        .patch(`/api/v1/grow/courses/${id}`)
        .set(admin.auth)
        .send({ public: true })
        .expect(200);
      expect(res.body.public).toBe(true);
      await http
        .patch(`/api/v1/grow/courses/${id}`)
        .set(admin.auth)
        .send({ restricted: true })
        .expect(200);
      expect(
        (await prisma.course.findUniqueOrThrow({ where: { id } })).public,
      ).toBe(false);
      const refused = await http
        .patch(`/api/v1/grow/courses/${id}`)
        .set(admin.auth)
        .send({ public: true })
        .expect(400);
      expect(refused.body.code).toBe("COURSE_NOT_PUBLIC_ELIGIBLE");
    });

    it("another organization's ADMIN cannot make the course public", async () => {
      const id = await course({ public: false });
      await http
        .patch(`/api/v1/grow/courses/${id}`)
        .set(otherAdmin.auth)
        .send({ public: true })
        .expect(404);
      expect(
        (await prisma.course.findUniqueOrThrow({ where: { id } })).public,
      ).toBe(false);
    });
  });

  describe("preview", () => {
    it("answers only the listed fields: never bodies, files, video keys or answers", async () => {
      const id = await course();
      const res = await preview(id).expect(200);
      expect(res.body).toEqual({
        id,
        title: "Public course",
        description: "About it",
        icon: "graduation",
        iconType: "LUCIDE",
        emoji: null,
        estimatedMinutes: 15,
        sections: [
          {
            title: "Basics",
            steps: [
              {
                title: "Read me",
                kind: "text",
                minutes: 5,
                optional: false,
                quiz: null,
              },
              {
                title: "Watch me",
                kind: "video",
                minutes: null,
                optional: true,
                quiz: null,
              },
              {
                title: "Check",
                kind: "quiz",
                minutes: 10,
                optional: false,
                quiz: { questionCount: 2, passPercent: 70 },
              },
            ],
          },
        ],
        organization: {
          id: admin.orgId,
          name: expect.any(String),
          logoUrl: null,
        },
        signupOpen: true,
      });
      expect(JSON.stringify(res.body)).not.toMatch(
        /SECRET|secret\.mp4|organizations\//,
      );
    });

    it("signupOpen follows the instance and organization switches", async () => {
      const id = await course();
      await setOrg({ externalSignupPaused: true });
      expect((await preview(id).expect(200)).body.signupOpen).toBe(false);
      await setOrg({ externalSignupPaused: false });
      await setInstance({ learnerSignupOpen: false });
      expect((await preview(id).expect(200)).body.signupOpen).toBe(false);
      await setInstance({ learnerSignupOpen: true });
    });

    it.each([
      ["public off", { public: false }],
      ["restricted", { restricted: true }],
      ["draft", { status: "DRAFT" as const }],
      ["archived", { status: "ARCHIVED" as const }],
    ])("404 when the course is %s", async (_, data) => {
      const id = await course(data);
      await preview(id).expect(404);
    });

    it("404 with either switch off, and for an unknown course", async () => {
      const id = await course();
      await setOrg({ publicCoursesEnabled: false });
      await preview(id).expect(404);
      await setOrg({ publicCoursesEnabled: true });
      await setInstance({ publicCoursesAllowed: false });
      await preview(id).expect(404);
      await setInstance({ publicCoursesAllowed: true });
      await preview(id).expect(200);
      await preview("00000000-0000-4000-8000-000000000000").expect(404);
    });

    it("is throttled per address", async () => {
      const id = await course();
      const ip = randomIp();
      let status = 200;
      for (let i = 0; i < 40 && status !== 429; i++) {
        status = (await preview(id, ip)).status;
      }
      expect(status).toBe(429);
    });
  });

  describe("logo", () => {
    it("404 while the organization has no logo", async () => {
      await setOrg({ logoUrl: null });
      await logo().expect(404);
    });

    it("serves a re-encoded PNG without EXIF, with safe headers and an ETag", async () => {
      const jpeg = await sharp({
        create: { width: 8, height: 8, channels: 3, background: "#336699" },
      })
        .jpeg()
        .withExif({ IFD0: { Copyright: "PRIVATE-EXIF-MARK" } })
        .toBuffer();
      expect(jpeg.includes("Exif")).toBe(true);
      const key = await uploadLogo(jpeg, "logo.jpg", "image/jpeg");
      await http
        .patch("/api/v1/org")
        .set(admin.auth)
        .send({ logoUrl: key })
        .expect(200);

      const res = await logo().expect(200);
      expect(res.headers["content-type"]).toBe("image/png");
      expect(res.headers["x-content-type-options"]).toBe("nosniff");
      expect(res.headers["content-security-policy"]).toBe("default-src 'none'");
      expect(res.headers["cache-control"]).toBe("public, max-age=3600");
      const body = res.body as Buffer;
      expect(body.subarray(1, 4).toString()).toBe("PNG");
      expect(body.includes("Exif")).toBe(false);
      expect(body.includes("PRIVATE-EXIF-MARK")).toBe(false);
      expect((await sharp(body).metadata()).exif).toBeUndefined();

      const etag = res.headers.etag;
      expect(etag).toBeTruthy();
      await logo().set("If-None-Match", etag).expect(304);

      const id = await course();
      expect((await preview(id).expect(200)).body.organization.logoUrl).toMatch(
        new RegExp(`/public/organizations/${admin.orgId}/logo$`),
      );
    });

    it("/files never serves the public copy", async () => {
      await http
        .get(`/api/v1/files/organizations/${admin.orgId}/public/logo.png`)
        .set(admin.auth)
        .expect((res) => expect([403, 404]).toContain(res.status));
    });

    it("404 with either switch off, and for another organization", async () => {
      await setOrg({ publicCoursesEnabled: false });
      await logo().expect(404);
      await setOrg({ publicCoursesEnabled: true });
      await setInstance({ publicCoursesAllowed: false });
      await logo().expect(404);
      await setInstance({ publicCoursesAllowed: true });
      await logo().expect(200);
      await logo(otherAdmin.orgId).expect(404);
    });

    it("removing the logo deletes the public copy", async () => {
      await http
        .patch("/api/v1/org")
        .set(admin.auth)
        .send({ logoUrl: null })
        .expect(200);
      await logo().expect(404);
      // Even if the column were set again by hand, the copy is gone.
      await setOrg({ logoUrl: `organizations/${admin.orgId}/uploads/x.png` });
      await logo().expect(404);
      await setOrg({ logoUrl: null });
    });

    it("turning public courses on makes the copy of an existing logo", async () => {
      const png = await sharp({
        create: { width: 4, height: 4, channels: 3, background: "#ff0000" },
      })
        .png()
        .toBuffer();
      const key = await uploadLogo(png, "logo.png", "image/png");
      await http
        .patch("/api/v1/org")
        .set(admin.auth)
        .send({ logoUrl: key, publicCoursesEnabled: false })
        .expect(200);
      // Drop the copy the logo change made, then turn the switch on.
      await app.get(StorageService).deleteFile(publicLogoKey(admin.orgId));
      await setInstance({ publicCoursesAllowed: true });
      await setOrg({ publicCoursesEnabled: true });
      await logo().expect(404);
      await setOrg({ publicCoursesEnabled: false });
      await http
        .patch("/api/v1/org")
        .set(admin.auth)
        .send({ publicCoursesEnabled: true })
        .expect(200);
      await logo().expect(200);
    });
  });
});
