import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { createActor, createTestApp, type TestActor } from "../../test-helpers";

describe("KNOW comments governance switches (e2e)", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let superAdmin: TestActor;
  let admin: TestActor;
  let editor: TestActor;
  let viewer: TestActor;
  let spaceId: string;
  let pageId: string;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(SystemPrismaService);
    superAdmin = await createActor(app, "super", "ADMIN");
    await prisma.user.update({
      where: { id: superAdmin.id },
      data: { isSuperAdmin: true },
    });

    admin = await createActor(app, "admin", "ADMIN");
    editor = await createActor(app, "editor", "COLLABORATOR", admin.orgId);
    viewer = await createActor(app, "viewer", "COLLABORATOR", admin.orgId);

    await prisma.instanceSettings.upsert({
      where: { id: 1 },
      create: { knowCommentsAllowed: true },
      update: { knowCommentsAllowed: true },
    });

    const spaceRes = await request(app.getHttpServer())
      .post("/api/v1/know/spaces")
      .set(admin.auth)
      .send({ name: "Docs", restricted: false })
      .expect(201);
    spaceId = spaceRes.body.data.id;

    await request(app.getHttpServer())
      .post(`/api/v1/know/spaces/${spaceId}/access`)
      .set(admin.auth)
      .send({ principalType: "USER", principalId: editor.id, role: "EDITOR" })
      .expect(201);

    const pageRes = await request(app.getHttpServer())
      .post(`/api/v1/know/spaces/${spaceId}/pages`)
      .set(admin.auth)
      .send({ title: "Policy Page", status: "PUBLISHED" })
      .expect(201);
    pageId = pageRes.body.data.id;
  });

  afterAll(async () => {
    await prisma.instanceSettings.update({
      where: { id: 1 },
      data: { knowCommentsAllowed: true },
    });
    await app.close();
  });

  it("defaults to enabled across all 4 levels and exposes effective flag in /auth/me and GET /pages/:id", async () => {
    const me = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set(viewer.auth)
      .expect(200);
    expect(me.body.user.organization.knowCommentsEnabled).toBe(true);

    const page = await request(app.getHttpServer())
      .get(`/api/v1/know/pages/${pageId}`)
      .set(viewer.auth)
      .expect(200);
    expect(page.body.data.commentsEnabled).toBe(true);
    expect(page.body.data.commentsPolicy).toEqual({
      instanceAllowed: true,
      orgEnabled: true,
      spaceEnabled: true,
      pageEnabled: true,
      featureEnabled: true,
      canComment: true,
      readOnlyReason: null,
    });
  });

  it("allows EDITOR to toggle page.commentsEnabled, rejects VIEWER with 403", async () => {
    await request(app.getHttpServer())
      .patch(`/api/v1/know/pages/${pageId}`)
      .set(viewer.auth)
      .send({ commentsEnabled: false })
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/know/pages/${pageId}`)
      .set(editor.auth)
      .send({ commentsEnabled: false })
      .expect(200);

    const page = await request(app.getHttpServer())
      .get(`/api/v1/know/pages/${pageId}`)
      .set(viewer.auth)
      .expect(200);
    expect(page.body.data.commentsEnabled).toBe(false);
    expect(page.body.data.commentsPolicy).toMatchObject({
      featureEnabled: true,
      canComment: false,
      readOnlyReason: "PAGE_DISABLED",
    });

    await request(app.getHttpServer())
      .patch(`/api/v1/know/pages/${pageId}`)
      .set(editor.auth)
      .send({ commentsEnabled: true })
      .expect(200);
  });

  it("allows MANAGER/ADMIN to toggle space.commentsEnabled, rejects EDITOR with 403", async () => {
    await request(app.getHttpServer())
      .patch(`/api/v1/know/spaces/${spaceId}`)
      .set(editor.auth)
      .send({ commentsEnabled: false })
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/know/spaces/${spaceId}`)
      .set(admin.auth)
      .send({ commentsEnabled: false })
      .expect(200);

    const page = await request(app.getHttpServer())
      .get(`/api/v1/know/pages/${pageId}`)
      .set(viewer.auth)
      .expect(200);
    expect(page.body.data.commentsPolicy).toMatchObject({
      featureEnabled: true,
      spaceEnabled: false,
      pageEnabled: true,
      canComment: false,
      readOnlyReason: "SPACE_DISABLED",
    });

    await request(app.getHttpServer())
      .patch(`/api/v1/know/spaces/${spaceId}`)
      .set(admin.auth)
      .send({ commentsEnabled: true })
      .expect(200);
  });

  it("enforces Instance -> Organization cascade and audits both switches", async () => {
    // Superadmin disables at instance level
    const instOff = await request(app.getHttpServer())
      .patch("/api/v1/instance/settings")
      .set(superAdmin.auth)
      .send({ knowCommentsAllowed: false })
      .expect(200);
    expect(instOff.body.knowCommentsAllowed).toBe(false);

    // Org admin cannot turn knowCommentsEnabled on while instance switch is off
    const refused = await request(app.getHttpServer())
      .patch("/api/v1/org")
      .set(admin.auth)
      .send({ knowCommentsEnabled: true })
      .expect(403);
    expect(refused.body.code).toBe("KNOW_COMMENTS_NOT_ALLOWED");

    // Effective policy on /auth/me and page is FEATURE_DISABLED
    const meOff = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set(viewer.auth)
      .expect(200);
    expect(meOff.body.user.organization.knowCommentsEnabled).toBe(false);

    const pageOff = await request(app.getHttpServer())
      .get(`/api/v1/know/pages/${pageId}`)
      .set(viewer.auth)
      .expect(200);
    expect(pageOff.body.data.commentsPolicy).toMatchObject({
      instanceAllowed: false,
      featureEnabled: false,
      canComment: false,
      readOnlyReason: "FEATURE_DISABLED",
    });

    // Re-enable at instance level, then disable at org level
    await request(app.getHttpServer())
      .patch("/api/v1/instance/settings")
      .set(superAdmin.auth)
      .send({ knowCommentsAllowed: true })
      .expect(200);

    const orgOff = await request(app.getHttpServer())
      .patch("/api/v1/org")
      .set(admin.auth)
      .send({ knowCommentsEnabled: false })
      .expect(200);
    expect(orgOff.body.knowCommentsEnabled).toBe(false);
    expect(orgOff.body.knowCommentsAllowed).toBe(true);

    const pageOrgOff = await request(app.getHttpServer())
      .get(`/api/v1/know/pages/${pageId}`)
      .set(viewer.auth)
      .expect(200);
    expect(pageOrgOff.body.data.commentsPolicy).toMatchObject({
      instanceAllowed: true,
      orgEnabled: false,
      featureEnabled: false,
      canComment: false,
      readOnlyReason: "FEATURE_DISABLED",
    });

    // Audit rows written for both instance and org
    const instanceAudits = await prisma.auditLog.count({
      where: { action: "InstanceSettings.SET_KNOW_COMMENTS" },
    });
    const orgAudits = await prisma.auditLog.count({
      where: {
        organizationId: admin.orgId,
        action: "Organization.SET_KNOW_COMMENTS",
      },
    });
    expect(instanceAudits).toBeGreaterThanOrEqual(2);
    expect(orgAudits).toBeGreaterThanOrEqual(1);
  });
});
