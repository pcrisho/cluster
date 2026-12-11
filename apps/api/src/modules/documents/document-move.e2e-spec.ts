import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { createActor, createTestApp, TestActor } from "../../test-helpers";

const pdf = (text: string) => Buffer.from(`%PDF-1.4\n${text}\n`);

describe("Moving a document e2e", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let http: ReturnType<typeof request>;
  let manager: TestActor; // manages the spaces it creates
  let editor: TestActor; // EDITOR of the space: writes pages, not the space root
  let reader: TestActor; // implicit VIEWER
  let outsider: TestActor; // another organization
  let spaceId: string;
  let otherSpaceId: string;

  const api = (p: string) => `/api/v1/know${p}`;
  const mkSpace = async (a: TestActor, name: string, restricted = false) =>
    (
      await http
        .post(api("/spaces"))
        .set(a.auth)
        .send({ name, restricted })
        .expect(201)
    ).body.data.id as string;
  const mkPage = async (a: TestActor, space: string, title: string) =>
    (
      await http
        .post(api(`/spaces/${space}/pages`))
        .set(a.auth)
        .send({ title })
        .expect(201)
    ).body.data.id as string;
  const upload = async (a: TestActor, path: string) =>
    (
      await http
        .post(api(path))
        .set(a.auth)
        .attach("file", pdf("content"), {
          filename: "doc.pdf",
          contentType: "application/pdf",
        })
        .expect(201)
    ).body.data as { id: string; currentVersion: { url: string } };
  const move = (a: TestActor, id: string, pageId: string | null) =>
    http
      .patch(api(`/documents/${id}/move`))
      .set(a.auth)
      .send({ pageId });
  const owner = async (id: string) =>
    prisma.document.findUniqueOrThrow({
      where: { id },
      select: { pageId: true, spaceId: true },
    });
  const download = (a: TestActor, url: string) =>
    http.get(new URL(url).pathname).set(a.auth);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(SystemPrismaService);
    http = request(app.getHttpServer());
    manager = await createActor(app, "move-mgr", "ADMIN");
    editor = await createActor(app, "move-ed", "COLLABORATOR", manager.orgId);
    reader = await createActor(app, "move-rd", "COLLABORATOR", manager.orgId);
    outsider = await createActor(app, "move-out", "ADMIN");
    spaceId = await mkSpace(manager, "Move");
    otherSpaceId = await mkSpace(manager, "Move other", true);
    await http
      .post(api(`/spaces/${spaceId}/access`))
      .set(manager.auth)
      .send({ principalType: "USER", principalId: editor.id, role: "EDITOR" })
      .expect(201);
  });

  afterAll(async () => app?.close());

  it("moves a document with its versions to another page, and deleting the old page keeps it", async () => {
    const from = await mkPage(manager, spaceId, "from");
    const to = await mkPage(manager, spaceId, "to");
    const doc = await upload(manager, `/pages/${from}/documents`);
    await http
      .post(api(`/documents/${doc.id}/versions`))
      .set(manager.auth)
      .attach("file", pdf("two"), {
        filename: "doc.pdf",
        contentType: "application/pdf",
      })
      .expect(201);

    const res = await move(manager, doc.id, to).expect(200);
    expect(res.body.data).toMatchObject({
      id: doc.id,
      pageId: to,
      spaceId: null,
    });
    expect(await owner(doc.id)).toEqual({ pageId: to, spaceId: null });

    const log = await prisma.auditLog.findFirst({
      where: { action: "Document.MOVE", entityId: doc.id },
    });
    expect(log).toMatchObject({
      actorId: manager.id,
      organizationId: manager.orgId,
      oldValues: { pageId: from, spaceId: null },
      newValues: { pageId: to, spaceId: null },
    });

    await http
      .delete(api(`/pages/${from}`))
      .set(manager.auth)
      .expect(200);
    const versions = await http
      .get(api(`/documents/${doc.id}/versions`))
      .set(manager.auth)
      .expect(200);
    expect(versions.body.data).toHaveLength(2);
    await download(manager, doc.currentVersion.url).expect(200);

    // A version added after the move belongs to the new page too.
    await http
      .post(api(`/documents/${doc.id}/versions`))
      .set(manager.auth)
      .attach("file", pdf("three"), {
        filename: "doc.pdf",
        contentType: "application/pdf",
      })
      .expect(201);
    await http
      .delete(api(`/pages/${to}`))
      .set(manager.auth)
      .expect(200);
    expect(await prisma.document.count({ where: { id: doc.id } })).toBe(0);
  });

  it("moves between a page and the space root", async () => {
    const page = await mkPage(manager, spaceId, "root trip");
    const doc = await upload(manager, `/pages/${page}/documents`);
    await move(manager, doc.id, null).expect(200);
    expect(await owner(doc.id)).toEqual({ pageId: null, spaceId });
    await move(manager, doc.id, page).expect(200);
    expect(await owner(doc.id)).toEqual({ pageId: page, spaceId: null });
  });

  it("moving to where it already is changes nothing", async () => {
    const page = await mkPage(manager, spaceId, "same");
    const doc = await upload(manager, `/pages/${page}/documents`);
    await move(manager, doc.id, page).expect(200);
    expect(
      await prisma.auditLog.count({
        where: { action: "Document.MOVE", entityId: doc.id },
      }),
    ).toBe(0);
  });

  it("an editor moves between pages but not to or from the space root", async () => {
    const a = await mkPage(editor, spaceId, "editor a");
    const b = await mkPage(editor, spaceId, "editor b");
    const doc = await upload(editor, `/pages/${a}/documents`);
    await move(editor, doc.id, b).expect(200);
    await move(editor, doc.id, null).expect(403);
    const rootDoc = await upload(manager, `/spaces/${spaceId}/documents`);
    await move(editor, rootDoc.id, a).expect(403);
    expect(await owner(doc.id)).toEqual({ pageId: b, spaceId: null });
    expect(await owner(rootDoc.id)).toEqual({ pageId: null, spaceId });
  });

  it("a reader cannot move", async () => {
    const a = await mkPage(manager, spaceId, "reader a");
    const b = await mkPage(manager, spaceId, "reader b");
    const doc = await upload(manager, `/pages/${a}/documents`);
    await move(reader, doc.id, b).expect(403);
    expect(await owner(doc.id)).toEqual({ pageId: a, spaceId: null });
  });

  it("refuses another space, and a page it cannot read", async () => {
    const a = await mkPage(manager, spaceId, "space a");
    const elsewhere = await mkPage(manager, otherSpaceId, "elsewhere");
    const doc = await upload(manager, `/pages/${a}/documents`);

    const res = await move(manager, doc.id, elsewhere).expect(400);
    expect(res.body.code).toBe("DOCUMENT_MOVE_OTHER_SPACE");

    const editorDoc = await upload(editor, `/pages/${a}/documents`);
    // The other space is restricted: for the editor it does not exist.
    await move(editor, editorDoc.id, elsewhere).expect(404);
    await move(manager, doc.id, "not-a-uuid").expect(400);
    expect(await owner(doc.id)).toEqual({ pageId: a, spaceId: null });
  });

  it("another organization can neither move a document nor receive one", async () => {
    const a = await mkPage(manager, spaceId, "org a");
    const doc = await upload(manager, `/pages/${a}/documents`);
    const outsiderSpace = await mkSpace(outsider, "Outsider");
    const outsiderPage = await mkPage(outsider, outsiderSpace, "theirs");
    const theirDoc = await upload(outsider, `/pages/${outsiderPage}/documents`);

    await move(outsider, doc.id, outsiderPage).expect(404);
    await move(manager, doc.id, outsiderPage).expect(404);
    await move(manager, theirDoc.id, a).expect(404);
    expect(await owner(doc.id)).toEqual({ pageId: a, spaceId: null });
    expect(await owner(theirDoc.id)).toEqual({
      pageId: outsiderPage,
      spaceId: null,
    });
  });
});
