import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { createActor, createTestApp, TestActor } from "../../test-helpers";

const PDF = Buffer.from("%PDF-1.4\nsecret-page-doc\n");
const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

describe("KNOW page access e2e", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let http: ReturnType<typeof request>;

  let admin: TestActor;
  let spaceManager: TestActor;
  let editorAllowed: TestActor; // space EDITOR + page EDITOR
  let editorDowngraded: TestActor; // space EDITOR + page VIEWER
  let editorExcluded: TestActor; // space EDITOR, not on page
  let spaceViewer: TestActor; // space VIEWER + page EDITOR (must stay VIEWER)
  let inSubArea: TestActor; // space EDITOR via subarea + page VIEWER via parent area
  let byPosition: TestActor; // space EDITOR + page VIEWER via position
  let otherOrgAdmin: TestActor;

  let spaceId: string;
  let rootPage: string;
  let secretParent: string;
  let inheritedChild: string;
  let inheritedDraft: string;
  let nestedRestricted: string;
  let publicTarget: string;
  let secretDoc: { id: string; versionId: string };

  const api = (p: string) => `/api/v1/know${p}`;
  const get = (a: TestActor, p: string) => http.get(api(p)).set(a.auth);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(SystemPrismaService);
    http = request(app.getHttpServer());

    admin = await createActor(app, "pa-admin", "ADMIN");
    const org = admin.orgId;
    spaceManager = await createActor(app, "pa-mgr", "COLLABORATOR", org);
    editorAllowed = await createActor(app, "pa-ed-ok", "COLLABORATOR", org);
    editorDowngraded = await createActor(
      app,
      "pa-ed-view",
      "COLLABORATOR",
      org,
    );
    editorExcluded = await createActor(app, "pa-ed-out", "COLLABORATOR", org);
    spaceViewer = await createActor(app, "pa-viewer", "COLLABORATOR", org);
    inSubArea = await createActor(app, "pa-area", "COLLABORATOR", org);
    byPosition = await createActor(app, "pa-pos", "COLLABORATOR", org);
    otherOrgAdmin = await createActor(app, "pa-other", "ADMIN");

    const dept = await prisma.orgNode.create({
      data: { name: "Legal", organizationId: org },
    });
    const subDept = await prisma.orgNode.create({
      data: { name: "Contracts", organizationId: org, parentId: dept.id },
    });
    const pos = await prisma.position.create({
      data: { name: "Auditor", organizationId: org, createdById: admin.id },
    });
    await prisma.userProfile.create({
      data: { userId: inSubArea.id, orgNodeId: subDept.id },
    });
    await prisma.userProfile.create({
      data: { userId: byPosition.id, positionId: pos.id },
    });

    spaceId = (
      await prisma.space.create({
        data: {
          name: "PageAccessSpace",
          restricted: false,
          organizationId: org,
          createdBy: admin.id,
        },
      })
    ).id;

    const addSpace = (userId: string, role: "MANAGER" | "EDITOR" | "VIEWER") =>
      prisma.spaceAccess.create({
        data: { spaceId, userId, role, createdById: admin.id },
      });
    await addSpace(spaceManager.id, "MANAGER");
    await addSpace(editorAllowed.id, "EDITOR");
    await addSpace(editorDowngraded.id, "EDITOR");
    await addSpace(editorExcluded.id, "EDITOR");
    await addSpace(inSubArea.id, "EDITOR");
    await addSpace(byPosition.id, "EDITOR");
    await addSpace(spaceViewer.id, "VIEWER");

    const mkPage = async (opts: {
      title: string;
      parentId?: string | null;
      restricted?: boolean;
      status?: "PUBLISHED" | "DRAFT";
      text?: string;
      linkedPageIds?: string[];
    }) =>
      (
        await prisma.page.create({
          data: {
            spaceId,
            title: opts.title,
            parentId: opts.parentId ?? null,
            restricted: opts.restricted ?? false,
            status: opts.status ?? "PUBLISHED",
            content: doc(opts.text ?? opts.title),
            searchText: opts.text ?? opts.title,
            linkedPageIds: opts.linkedPageIds ?? [],
            authorId: admin.id,
            publishedAt:
              (opts.status ?? "PUBLISHED") === "PUBLISHED" ? new Date() : null,
          },
        })
      ).id;

    publicTarget = await mkPage({
      title: "Public Hub",
      text: "public hub text",
    });
    rootPage = await mkPage({ title: "Root Page", text: "root page text" });
    secretParent = await mkPage({
      title: "Executive Vault",
      parentId: rootPage,
      restricted: true,
      text: "xylophone secret vault",
      linkedPageIds: [publicTarget],
    });
    inheritedChild = await mkPage({
      title: "Inherited Board Notes",
      parentId: secretParent,
      text: "xylophone inherited notes",
    });
    inheritedDraft = await mkPage({
      title: "Secret Draft Under Vault",
      parentId: secretParent,
      status: "DRAFT",
      text: "xylophone secret draft",
    });
    nestedRestricted = await mkPage({
      title: "Nested Inner Vault",
      parentId: inheritedChild,
      restricted: true,
      text: "xylophone nested inner",
    });

    const addPage = (pageId: string, data: Record<string, unknown>) =>
      prisma.pageAccess.create({
        data: { pageId, createdById: admin.id, ...data } as never,
      });

    // Entries on secretParent
    await addPage(secretParent, { userId: editorAllowed.id, role: "EDITOR" });
    await addPage(secretParent, {
      userId: editorDowngraded.id,
      role: "VIEWER",
    });
    await addPage(secretParent, { userId: spaceViewer.id, role: "EDITOR" }); // must be capped at VIEWER
    await addPage(secretParent, { orgNodeId: dept.id, role: "VIEWER" });
    await addPage(secretParent, { positionId: pos.id, role: "VIEWER" });

    // Entries on nestedRestricted: even listing editorExcluded and giving editorDowngraded EDITOR must NOT widen parent
    await addPage(nestedRestricted, {
      userId: editorExcluded.id,
      role: "EDITOR",
    });
    await addPage(nestedRestricted, {
      userId: editorDowngraded.id,
      role: "EDITOR",
    });
    await addPage(nestedRestricted, {
      userId: editorAllowed.id,
      role: "VIEWER",
    });

    // Upload a document onto inheritedChild
    const upload = await http
      .post(`/api/v1/know/pages/${inheritedChild}/documents`)
      .set(admin.auth)
      .attach("file", PDF, {
        filename: "board-secret-pack.pdf",
        contentType: "application/pdf",
      })
      .expect(201);
    secretDoc = {
      id: upload.body.data.id,
      versionId: upload.body.data.currentVersion.id,
    };
  }, 30000);

  afterAll(async () => {
    await app.close();
  });

  describe("read & role resolution", () => {
    it("allows ADMIN and space MANAGER on all restricted pages even with 0 entries for them", async () => {
      for (const actor of [admin, spaceManager]) {
        const res = await get(actor, `/pages/${nestedRestricted}`).expect(200);
        expect(res.body.data.myRole).toBe("MANAGER");
        expect(res.body.data.restricted).toBe(true);
        expect(res.body.data.inheritedRestricted).toBe(true);
        expect(res.body.data.inheritedFrom).toEqual([
          { id: secretParent, title: "Executive Vault" },
        ]);
        await get(actor, `/pages/${inheritedDraft}`).expect(200);
      }
    });

    it("returns 404 to excluded space editors across the entire restricted subtree (including nested page listing them)", async () => {
      await get(editorExcluded, `/pages/${rootPage}`).expect(200);
      await get(editorExcluded, `/pages/${secretParent}`).expect(404);
      await get(editorExcluded, `/pages/${inheritedChild}`).expect(404);
      await get(editorExcluded, `/pages/${inheritedDraft}`).expect(404);
      await get(editorExcluded, `/pages/${nestedRestricted}`).expect(404);
      await get(otherOrgAdmin, `/pages/${secretParent}`).expect(404);
    });

    it("narrows space EDITOR to VIEWER and hides drafts under restricted parent", async () => {
      const parentRes = await get(
        editorDowngraded,
        `/pages/${secretParent}`,
      ).expect(200);
      expect(parentRes.body.data.myRole).toBe("VIEWER");
      expect(parentRes.body.data.space.myRole).toBe("EDITOR");

      const childRes = await get(
        editorDowngraded,
        `/pages/${inheritedChild}`,
      ).expect(200);
      expect(childRes.body.data.myRole).toBe("VIEWER");
      expect(childRes.body.data.inheritedRestricted).toBe(true);

      // Downgraded to VIEWER -> draft child is invisible (404)
      await get(editorDowngraded, `/pages/${inheritedDraft}`).expect(404);

      // Nested restricted page gave EDITOR, but ancestor gave VIEWER -> stays VIEWER
      const nestedRes = await get(
        editorDowngraded,
        `/pages/${nestedRestricted}`,
      ).expect(200);
      expect(nestedRes.body.data.myRole).toBe("VIEWER");

      // editorAllowed had EDITOR on parent, VIEWER on nested -> narrowed to VIEWER on nested
      expect(
        (await get(editorAllowed, `/pages/${secretParent}`).expect(200)).body
          .data.myRole,
      ).toBe("EDITOR");
      expect(
        (await get(editorAllowed, `/pages/${inheritedDraft}`).expect(200)).body
          .data.myRole,
      ).toBe("EDITOR");
      expect(
        (await get(editorAllowed, `/pages/${nestedRestricted}`).expect(200))
          .body.data.myRole,
      ).toBe("VIEWER");
    });

    it("never elevates a space VIEWER listed as EDITOR on a restricted page", async () => {
      const res = await get(spaceViewer, `/pages/${secretParent}`).expect(200);
      expect(res.body.data.myRole).toBe("VIEWER");
      await http
        .patch(api(`/pages/${secretParent}`))
        .set(spaceViewer.auth)
        .send({ icon: "star" })
        .expect(403);
    });

    it("matches area (including subareas) and position principals on restricted pages", async () => {
      expect(
        (await get(inSubArea, `/pages/${inheritedChild}`).expect(200)).body.data
          .myRole,
      ).toBe("VIEWER");
      expect(
        (await get(byPosition, `/pages/${inheritedChild}`).expect(200)).body
          .data.myRole,
      ).toBe("VIEWER");
    });
  });

  describe("write guards, versions, export, create and documents", () => {
    it("blocks edits, versions and uploads with 403 for VIEWER and 404 for excluded", async () => {
      await http
        .patch(api(`/pages/${secretParent}`))
        .set(editorDowngraded.auth)
        .send({ icon: "star" })
        .expect(403);
      await http
        .patch(api(`/pages/${secretParent}`))
        .set(editorExcluded.auth)
        .send({ icon: "star" })
        .expect(404);

      await http
        .post(api(`/pages/${inheritedChild}/versions`))
        .set(editorDowngraded.auth)
        .send({ label: "v1" })
        .expect(403);
      await http
        .get(api(`/pages/${inheritedChild}/versions`))
        .set(editorDowngraded.auth)
        .expect(403);
      await http
        .get(api(`/pages/${inheritedChild}/versions`))
        .set(editorExcluded.auth)
        .expect(404);

      await get(editorDowngraded, `/pages/${inheritedChild}/export`).expect(
        200,
      );
      await get(editorExcluded, `/pages/${inheritedChild}/export`).expect(404);

      await http
        .post(`/api/v1/know/pages/${inheritedChild}/documents`)
        .set(editorDowngraded.auth)
        .attach("file", PDF, {
          filename: "nope.pdf",
          contentType: "application/pdf",
        })
        .expect(403);

      // Document download: readable by VIEWER, 404 for excluded
      await http
        .get(
          `/api/v1/know/documents/${secretDoc.id}/versions/${secretDoc.versionId}/download`,
        )
        .set(editorDowngraded.auth)
        .expect(200);
      await http
        .get(
          `/api/v1/know/documents/${secretDoc.id}/versions/${secretDoc.versionId}/download`,
        )
        .set(editorExcluded.auth)
        .expect(404);
    });

    it("enforces parent permissions on page create and Markdown import without leaking invisible parent existence", async () => {
      await http
        .post(api(`/spaces/${spaceId}/pages`))
        .set(editorExcluded.auth)
        .send({ title: "Sneak", parentId: secretParent })
        .expect(400);

      await http
        .post(api(`/spaces/${spaceId}/pages`))
        .set(editorDowngraded.auth)
        .send({ title: "No Write", parentId: secretParent })
        .expect(403);

      await http
        .post(api(`/spaces/${spaceId}/pages/import`))
        .set(editorExcluded.auth)
        .send({ markdown: "# Sneak", parentId: secretParent })
        .expect(400);

      await http
        .post(api(`/spaces/${spaceId}/pages/import`))
        .set(editorDowngraded.auth)
        .send({ markdown: "# No Write", parentId: secretParent })
        .expect(403);
    });
  });

  describe("tree, space files, search, mentions, resolve and backlinks", () => {
    it("filters tree and hides restricted children from _count.children", async () => {
      const excludedTree = (
        await get(editorExcluded, `/spaces/${spaceId}/pages`).expect(200)
      ).body.data;
      const excludedIds = excludedTree.map((p: { id: string }) => p.id);
      expect(excludedIds).toContain(rootPage);
      expect(excludedIds).not.toContain(secretParent);
      expect(excludedIds).not.toContain(inheritedChild);
      expect(excludedIds).not.toContain(nestedRestricted);
      // rootPage's only child is secretParent -> must report 0 children for excluded user
      const rootForExcluded = excludedTree.find(
        (p: { id: string }) => p.id === rootPage,
      );
      expect(rootForExcluded._count.children).toBe(0);
      expect(
        (await get(editorExcluded, `/pages/${rootPage}`).expect(200)).body.data
          ._count.children,
      ).toBe(0);

      // For editorDowngraded, secretParent is visible (VIEWER), inheritedDraft is hidden
      const downgradedTree = (
        await get(editorDowngraded, `/spaces/${spaceId}/pages`).expect(200)
      ).body.data;
      const secNode = downgradedTree.find(
        (p: { id: string }) => p.id === secretParent,
      );
      expect(secNode.restricted).toBe(true);
      expect(secNode.inheritedRestricted).toBe(false);
      expect(secNode.myRole).toBe("VIEWER");
      expect(secNode._count.children).toBe(1); // only inheritedChild, NOT inheritedDraft
    });

    it("filters space files, file search, page search, mentions, resolve and backlinks", async () => {
      // Space files
      const adminFiles = (
        await http
          .get(api(`/spaces/${spaceId}/files`))
          .set(admin.auth)
          .expect(200)
      ).body.data;
      expect(adminFiles.map((f: { id: string }) => f.id)).toContain(
        secretDoc.id,
      );
      const excludedFiles = (
        await http
          .get(api(`/spaces/${spaceId}/files`))
          .set(editorExcluded.auth)
          .expect(200)
      ).body.data;
      expect(excludedFiles.map((f: { id: string }) => f.id)).not.toContain(
        secretDoc.id,
      );

      // File search
      const searchFilesAdmin = (
        await get(admin, `/search/files?q=board-secret`).expect(200)
      ).body.data;
      expect(searchFilesAdmin.map((f: { id: string }) => f.id)).toContain(
        secretDoc.id,
      );
      const searchFilesOut = (
        await get(editorExcluded, `/search/files?q=board-secret`).expect(200)
      ).body.data;
      expect(searchFilesOut.map((f: { id: string }) => f.id)).not.toContain(
        secretDoc.id,
      );

      // Page search
      const searchAdmin = (await get(admin, `/search?q=xylophone`).expect(200))
        .body.data;
      expect(searchAdmin.length).toBeGreaterThanOrEqual(4);
      const searchOut = (
        await get(editorExcluded, `/search?q=xylophone`).expect(200)
      ).body.data;
      expect(searchOut).toEqual([]);
      const searchDown = (
        await get(editorDowngraded, `/search?q=xylophone`).expect(200)
      ).body.data;
      expect(searchDown.map((p: { id: string }) => p.id)).not.toContain(
        inheritedDraft,
      );

      // Mentions
      const mentionsOut = (
        await get(editorExcluded, `/pages/search?q=Executive`).expect(200)
      ).body.data;
      expect(mentionsOut.map((p: { id: string }) => p.id)).not.toContain(
        secretParent,
      );

      // Resolve (used by GROW PageMentionView too)
      const resolvedOut = (
        await get(
          editorExcluded,
          `/pages/resolve?ids=${publicTarget},${secretParent},${inheritedChild}`,
        ).expect(200)
      ).body.data;
      expect(resolvedOut.map((p: { id: string }) => p.id)).toEqual([
        publicTarget,
      ]);

      // Backlinks
      const backlinksAdmin = (
        await get(admin, `/pages/${publicTarget}/backlinks`).expect(200)
      ).body.data;
      expect(backlinksAdmin.map((p: { id: string }) => p.id)).toContain(
        secretParent,
      );
      const backlinksOut = (
        await get(editorExcluded, `/pages/${publicTarget}/backlinks`).expect(
          200,
        )
      ).body.data;
      expect(backlinksOut.map((p: { id: string }) => p.id)).not.toContain(
        secretParent,
      );
    });
  });

  describe("moving pages across restricted branches", () => {
    it("applies destination inheritance dynamically and enforces target permissions", async () => {
      const movable = (
        await http
          .post(api(`/spaces/${spaceId}/pages`))
          .set(admin.auth)
          .send({ title: "Movable Page", status: "PUBLISHED" })
          .expect(201)
      ).body.data.id;

      // Initially visible to editorExcluded
      await get(editorExcluded, `/pages/${movable}`).expect(200);

      // editorExcluded cannot move under invisible secretParent -> 400
      await http
        .patch(api(`/pages/${movable}/move`))
        .set(editorExcluded.auth)
        .send({ parentId: secretParent, index: 0 })
        .expect(400);

      // editorDowngraded cannot move under VIEWER secretParent -> 403
      await http
        .patch(api(`/pages/${movable}/move`))
        .set(editorDowngraded.auth)
        .send({ parentId: secretParent, index: 0 })
        .expect(403);

      // Admin moves it under secretParent -> immediately hidden from editorExcluded and narrowed to VIEWER for editorDowngraded
      await http
        .patch(api(`/pages/${movable}/move`))
        .set(admin.auth)
        .send({ parentId: secretParent, index: 0 })
        .expect(200);
      await get(editorExcluded, `/pages/${movable}`).expect(404);
      expect(
        (await get(editorDowngraded, `/pages/${movable}`).expect(200)).body.data
          .myRole,
      ).toBe("VIEWER");

      // Admin moves it back to root -> visible again to editorExcluded
      await http
        .patch(api(`/pages/${movable}/move`))
        .set(admin.auth)
        .send({ parentId: null, index: 0 })
        .expect(200);
      await get(editorExcluded, `/pages/${movable}`).expect(200);
    });
  });
});
