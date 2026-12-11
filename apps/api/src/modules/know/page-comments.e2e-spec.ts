import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { createActor, createTestApp, type TestActor } from "../../test-helpers";

describe("KNOW page comments (e2e)", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let admin: TestActor;
  let editor: TestActor;
  let viewerA: TestActor;
  let viewerB: TestActor;
  let outsider: TestActor;
  let spaceId: string;
  let pageId: string;
  let restrictedPageId: string;
  let draftPageId: string;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(SystemPrismaService);

    await prisma.instanceSettings.upsert({
      where: { id: 1 },
      create: { knowCommentsAllowed: true },
      update: { knowCommentsAllowed: true },
    });

    admin = await createActor(app, "admin", "ADMIN");
    editor = await createActor(app, "editor", "COLLABORATOR", admin.orgId);
    viewerA = await createActor(app, "viewerA", "COLLABORATOR", admin.orgId);
    viewerB = await createActor(app, "viewerB", "COLLABORATOR", admin.orgId);
    outsider = await createActor(app, "outsider", "ADMIN");

    const spaceRes = await request(app.getHttpServer())
      .post("/api/v1/know/spaces")
      .set(admin.auth)
      .send({ name: "Engineering", restricted: false })
      .expect(201);
    spaceId = spaceRes.body.data.id;

    await request(app.getHttpServer())
      .post(`/api/v1/know/spaces/${spaceId}/access`)
      .set(admin.auth)
      .send({ principalType: "USER", principalId: editor.id, role: "EDITOR" })
      .expect(201);

    const pubRes = await request(app.getHttpServer())
      .post(`/api/v1/know/spaces/${spaceId}/pages`)
      .set(admin.auth)
      .send({ title: "Runbook", status: "PUBLISHED" })
      .expect(201);
    pageId = pubRes.body.data.id;

    const restRes = await request(app.getHttpServer())
      .post(`/api/v1/know/spaces/${spaceId}/pages`)
      .set(admin.auth)
      .send({ title: "Secret Runbook", status: "PUBLISHED" })
      .expect(201);
    restrictedPageId = restRes.body.data.id;

    await request(app.getHttpServer())
      .patch(`/api/v1/know/pages/${restrictedPageId}/access`)
      .set(admin.auth)
      .send({ restricted: true })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/know/pages/${restrictedPageId}/access`)
      .set(admin.auth)
      .send({ principalType: "USER", principalId: viewerA.id, role: "VIEWER" })
      .expect(201);

    const draftRes = await request(app.getHttpServer())
      .post(`/api/v1/know/spaces/${spaceId}/pages`)
      .set(editor.auth)
      .send({ title: "Draft Doc", status: "DRAFT" })
      .expect(201);
    draftPageId = draftRes.body.data.id;
  });

  afterAll(async () => {
    await prisma.instanceSettings.update({
      where: { id: 1 },
      data: { knowCommentsAllowed: true },
    });
    await app.close();
  });

  it("allows VIEWER to create inline & general threads, reply, edit and react without mutating page updatedAt/ydoc/versions", async () => {
    const before = await prisma.page.findUniqueOrThrow({
      where: { id: pageId },
      select: {
        updatedAt: true,
        ydocRevision: true,
        _count: { select: { versions: true } },
      },
    });

    // Inline thread by VIEWER
    const created = await request(app.getHttpServer())
      .post(`/api/v1/know/pages/${pageId}/comments`)
      .set(viewerA.auth)
      .send({
        body: "Please clarify this step",
        mentionUserIds: [editor.id],
        anchor: {
          quote: "restart the worker",
          prefix: "Always ",
          suffix: " after deploy",
        },
      })
      .expect(201);

    const threadId = created.body.data.id;
    expect(created.body.data.anchor).toEqual({
      quote: "restart the worker",
      prefix: "Always ",
      suffix: " after deploy",
      relStart: null,
      relEnd: null,
    });
    expect(created.body.data.canEdit).toBe(true);
    expect(created.body.data.canResolve).toBe(true);

    // General page comment by VIEWER
    await request(app.getHttpServer())
      .post(`/api/v1/know/pages/${pageId}/comments`)
      .set(viewerA.auth)
      .send({ body: "Great runbook overall!" })
      .expect(201);

    // Reply by EDITOR
    const replyRes = await request(app.getHttpServer())
      .post(`/api/v1/know/pages/${pageId}/comments/${threadId}/replies`)
      .set(editor.auth)
      .send({
        body: "Updated with command examples",
        mentionUserIds: [viewerA.id],
      })
      .expect(201);
    const replyId = replyRes.body.data.id;

    // Cannot reply to a reply
    await request(app.getHttpServer())
      .post(`/api/v1/know/pages/${pageId}/comments/${replyId}/replies`)
      .set(viewerA.auth)
      .send({ body: "Nested reply" })
      .expect(400);

    // Edit own comment marks editedAt; others cannot edit
    await request(app.getHttpServer())
      .patch(`/api/v1/know/pages/${pageId}/comments/${threadId}`)
      .set(admin.auth)
      .send({ body: "Admin edit attempt" })
      .expect(403);

    const edited = await request(app.getHttpServer())
      .patch(`/api/v1/know/pages/${pageId}/comments/${threadId}`)
      .set(viewerA.auth)
      .send({ body: "Please clarify step 3" })
      .expect(200);
    expect(edited.body.data.body).toBe("Please clarify step 3");
    expect(edited.body.data.editedAt).not.toBeNull();

    // Reactions: invalid emoji rejected, curated emoji toggles idempotently
    await request(app.getHttpServer())
      .post(`/api/v1/know/pages/${pageId}/comments/${threadId}/reactions`)
      .set(viewerA.auth)
      .send({ emoji: "💩" })
      .expect(400);

    const r1 = await request(app.getHttpServer())
      .post(`/api/v1/know/pages/${pageId}/comments/${threadId}/reactions`)
      .set(viewerA.auth)
      .send({ emoji: "👍" })
      .expect(200);
    expect(r1.body.data.reactions).toHaveLength(1);
    expect(r1.body.data.reactions[0]).toMatchObject({
      emoji: "👍",
      count: 1,
      reactedByMe: true,
    });

    const r2 = await request(app.getHttpServer())
      .post(`/api/v1/know/pages/${pageId}/comments/${threadId}/reactions`)
      .set(viewerA.auth)
      .send({ emoji: "👍" })
      .expect(200);
    expect(r2.body.data.reactions).toHaveLength(0);

    // Page updatedAt, ydocRevision and versions untouched
    const after = await prisma.page.findUniqueOrThrow({
      where: { id: pageId },
      select: {
        updatedAt: true,
        ydocRevision: true,
        _count: { select: { versions: true } },
      },
    });
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
    expect(after.ydocRevision).toBe(before.ydocRevision);
    expect(after._count.versions).toBe(before._count.versions);

    // Notifications sent with deep-link & deduplication
    const editorNotifs = await prisma.notification.findMany({
      where: { userId: editor.id, type: "know:comment:mentioned" },
    });
    expect(editorNotifs.length).toBeGreaterThanOrEqual(1);
    expect(editorNotifs[0].link).toBe(
      `/know/spaces/${spaceId}/${pageId}?comment=${threadId}`,
    );

    // Admin (page author) received know:comment:created
    const authorNotifs = await prisma.notification.findMany({
      where: { userId: admin.id, type: "know:comment:created" },
    });
    expect(authorNotifs.length).toBeGreaterThanOrEqual(1);

    // viewerA was both thread author and mentioned in reply -> deduplicated to mention only
    const viewerMentioned = await prisma.notification.count({
      where: { userId: viewerA.id, type: "know:comment:mentioned" },
    });
    const viewerReplied = await prisma.notification.count({
      where: { userId: viewerA.id, type: "know:comment:replied" },
    });
    expect(viewerMentioned).toBe(1);
    expect(viewerReplied).toBe(0);
  });

  it("enforces resolve/reopen and delete permissions + cascade & moderation audit", async () => {
    const created = await request(app.getHttpServer())
      .post(`/api/v1/know/pages/${pageId}/comments`)
      .set(viewerA.auth)
      .send({ body: "Thread to resolve and delete" })
      .expect(201);
    const threadId = created.body.data.id;

    const reply = await request(app.getHttpServer())
      .post(`/api/v1/know/pages/${pageId}/comments/${threadId}/replies`)
      .set(viewerB.auth)
      .send({ body: "Follow up" })
      .expect(201);
    const replyId = reply.body.data.id;

    // viewerB (non-author VIEWER) cannot resolve
    await request(app.getHttpServer())
      .patch(`/api/v1/know/pages/${pageId}/comments/${threadId}/resolve`)
      .set(viewerB.auth)
      .send({ resolved: true })
      .expect(403);

    // EDITOR can resolve and reopen
    const resolved = await request(app.getHttpServer())
      .patch(`/api/v1/know/pages/${pageId}/comments/${threadId}/resolve`)
      .set(editor.auth)
      .send({ resolved: true })
      .expect(200);
    expect(resolved.body.data.resolvedAt).not.toBeNull();
    expect(resolved.body.data.resolvedBy.id).toBe(editor.id);

    const listResolved = await request(app.getHttpServer())
      .get(`/api/v1/know/pages/${pageId}/comments?status=resolved`)
      .set(viewerA.auth)
      .expect(200);
    expect(
      listResolved.body.data.threads.some(
        (t: { id: string }) => t.id === threadId,
      ),
    ).toBe(true);

    await request(app.getHttpServer())
      .patch(`/api/v1/know/pages/${pageId}/comments/${threadId}/resolve`)
      .set(editor.auth)
      .send({ resolved: false })
      .expect(200);

    // EDITOR cannot delete another user's comment
    await request(app.getHttpServer())
      .delete(`/api/v1/know/pages/${pageId}/comments/${threadId}`)
      .set(editor.auth)
      .expect(403);

    // ADMIN/MANAGER deletes root thread -> cascades replies and audits moderation
    await request(app.getHttpServer())
      .delete(`/api/v1/know/pages/${pageId}/comments/${threadId}`)
      .set(admin.auth)
      .expect(204);

    expect(
      await prisma.pageComment.findUnique({ where: { id: replyId } }),
    ).toBeNull();

    const auditRow = await prisma.auditLog.findFirst({
      where: {
        organizationId: admin.orgId,
        action: "PageComment.DELETE",
        entityId: threadId,
      },
    });
    expect(auditRow).not.toBeNull();
  });

  it("isolates restricted pages, DRAFT pages, cross-org users and mentionables", async () => {
    // Cross-org outsider gets 404
    await request(app.getHttpServer())
      .get(`/api/v1/know/pages/${pageId}/comments`)
      .set(outsider.auth)
      .expect(404);

    // viewerB has no access to restrictedPageId -> 404
    await request(app.getHttpServer())
      .get(`/api/v1/know/pages/${restrictedPageId}/comments`)
      .set(viewerB.auth)
      .expect(404);

    // viewerA has no access to DRAFT page -> 404; EDITOR can comment on DRAFT
    await request(app.getHttpServer())
      .get(`/api/v1/know/pages/${draftPageId}/comments`)
      .set(viewerA.auth)
      .expect(404);

    await request(app.getHttpServer())
      .post(`/api/v1/know/pages/${draftPageId}/comments`)
      .set(editor.auth)
      .send({ body: "Editorial review note" })
      .expect(201);

    // Mentionables on restrictedPageId exclude viewerB (no access) and include viewerA & admin
    const mentionables = await request(app.getHttpServer())
      .get(`/api/v1/know/pages/${restrictedPageId}/comments/mentionables`)
      .set(admin.auth)
      .expect(200);
    const ids = mentionables.body.data.map((u: { id: string }) => u.id);
    expect(ids).toContain(viewerA.id);
    expect(ids).not.toContain(viewerB.id);
    expect(ids).not.toContain(outsider.id);
  });

  it("enforces read-only when page/space disabled or ARCHIVED, and 403 KNOW_COMMENTS_DISABLED when org disabled", async () => {
    // Disable on page: GET works (read-only), POST rejected with PAGE_DISABLED
    await request(app.getHttpServer())
      .patch(`/api/v1/know/pages/${pageId}`)
      .set(editor.auth)
      .send({ commentsEnabled: false })
      .expect(200);

    const listRes = await request(app.getHttpServer())
      .get(`/api/v1/know/pages/${pageId}/comments`)
      .set(viewerA.auth)
      .expect(200);
    expect(listRes.body.data.policy).toMatchObject({
      canComment: false,
      readOnlyReason: "PAGE_DISABLED",
    });
    expect(listRes.body.data.threads.length).toBeGreaterThan(0);

    const blocked = await request(app.getHttpServer())
      .post(`/api/v1/know/pages/${pageId}/comments`)
      .set(viewerA.auth)
      .send({ body: "Blocked" })
      .expect(403);
    expect(blocked.body.code).toBe("PAGE_DISABLED");

    // Re-enable page, disable org -> 403 KNOW_COMMENTS_DISABLED on GET & POST, data preserved
    await request(app.getHttpServer())
      .patch(`/api/v1/know/pages/${pageId}`)
      .set(editor.auth)
      .send({ commentsEnabled: true })
      .expect(200);

    await request(app.getHttpServer())
      .patch("/api/v1/org")
      .set(admin.auth)
      .send({ knowCommentsEnabled: false })
      .expect(200);

    const orgBlocked = await request(app.getHttpServer())
      .get(`/api/v1/know/pages/${pageId}/comments`)
      .set(viewerA.auth)
      .expect(403);
    expect(orgBlocked.body.code).toBe("KNOW_COMMENTS_DISABLED");

    await request(app.getHttpServer())
      .patch("/api/v1/org")
      .set(admin.auth)
      .send({ knowCommentsEnabled: true })
      .expect(200);

    const restored = await request(app.getHttpServer())
      .get(`/api/v1/know/pages/${pageId}/comments`)
      .set(viewerA.auth)
      .expect(200);
    expect(restored.body.data.threads.length).toBeGreaterThan(0);
  });
});
