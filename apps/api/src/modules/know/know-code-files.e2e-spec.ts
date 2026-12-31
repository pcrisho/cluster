import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { createActor, createTestApp, TestActor } from "../../test-helpers";

const TEXT = Buffer.from("select 1\n");

interface SavedDoc {
  id: string;
  name: string;
  currentVersion: { id: string };
}

/** Code files behind the instance's two switches (docs/specs/know/code-files). */
describe("KNOW code files e2e", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let http: ReturnType<typeof request>;
  let superAdmin: TestActor;
  let owner: TestActor;
  let pageId: string;

  const api = (p: string) => `/api/v1/know${p}`;
  const allow = (code: boolean, scripts: boolean) =>
    prisma.instanceSettings.update({
      where: { id: 1 },
      data: { knowCodeFilesAllowed: code, knowScriptFilesAllowed: scripts },
    });
  const post = (path: string, name: string, content = TEXT, who = owner) =>
    http.post(api(path)).set(who.auth).attach("file", content, {
      filename: name,
      contentType: "application/octet-stream",
    });
  const create = (name: string, content = TEXT, who = owner) =>
    post(`/pages/${pageId}/documents`, name, content, who);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(SystemPrismaService);
    http = request(app.getHttpServer());
    superAdmin = await createActor(app, "code-super", "ADMIN");
    await prisma.user.update({
      where: { id: superAdmin.id },
      data: { isSuperAdmin: true },
    });
    owner = await createActor(app, "code-owner", "ADMIN");
    const space = await http
      .post(api("/spaces"))
      .set(owner.auth)
      .send({ name: "Code" })
      .expect(201);
    const page = await http
      .post(api(`/spaces/${space.body.data.id}/pages`))
      .set(owner.auth)
      .send({ title: "Code page" })
      .expect(201);
    pageId = page.body.data.id;
  });

  beforeEach(() => allow(false, false));

  afterAll(async () => {
    await allow(false, false);
    await app?.close();
  });

  it("refuses code while its group is off", async () => {
    const res = await create("main.py").expect(400);
    expect(res.body.code).toBe("FILE_TYPE_DISABLED");
    await create("notes.txt").expect(201);
  });

  it("opens each group on its own", async () => {
    await allow(true, false);
    const python = await create("main.py").expect(201);
    expect(python.body.data.name).toBe("main.py");
    expect(python.body.data.currentVersion.mimetype).toBe("text/plain");
    expect((await create("app.js").expect(400)).body.code).toBe(
      "FILE_TYPE_DISABLED",
    );
    await allow(false, true);
    await create("app.js").expect(201);
    await create("main.py").expect(400);
  });

  it("serves an HTML file as plain text, never inline", async () => {
    await allow(false, true);
    const { id, currentVersion } = (
      await create("evil.html", Buffer.from("<script>alert(1)</script>"))
    ).body.data;
    for (const query of ["", "?inline=1"]) {
      const res = await http
        .get(
          api(
            `/documents/${id}/versions/${currentVersion.id}/download${query}`,
          ),
        )
        .set(owner.auth)
        .expect(200);
      expect(res.headers["content-type"]).toMatch(/^text\/plain/);
      expect(res.headers["content-disposition"]).toMatch(/^attachment/);
      expect(res.headers["content-disposition"]).toContain("evil.html");
    }
  });

  it("refuses a new version once the group is off and keeps serving the file", async () => {
    await allow(true, false);
    const { id, currentVersion } = (await create("job.py").expect(201)).body
      .data;
    await allow(false, false);
    const res = await post(`/documents/${id}/versions`, "job.py").expect(400);
    expect(res.body.code).toBe("FILE_TYPE_DISABLED");
    await http
      .get(api(`/documents/${id}/versions/${currentVersion.id}/download`))
      .set(owner.auth)
      .expect(200);
  });

  it("keeps a version in the document's own type", async () => {
    await allow(true, false);
    const { id } = (await create("consulta.sql").expect(201)).body.data;
    const res = await post(`/documents/${id}/versions`, "x.py").expect(400);
    expect(res.body.code).toBe("DOCUMENT_TYPE_MISMATCH");
    await post(`/documents/${id}/versions`, "consulta v2.SQL").expect(201);
  });

  it("never lets GROW take code files", async () => {
    await allow(true, true);
    const course = await http
      .post("/api/v1/grow/courses")
      .set(owner.auth)
      .send({ title: "Code course" })
      .expect(201);
    const courseId = course.body.id ?? course.body.data.id;
    const res = await http
      .post(`/api/v1/grow/courses/${courseId}/files`)
      .set(owner.auth)
      .attach("file", TEXT, { filename: "main.py", contentType: "text/plain" })
      .expect(400);
    expect(res.body.code).toBe("FILE_TYPE_UNSUPPORTED");
  });

  it("lets only the superadmin change the switches, audited", async () => {
    const patch = (who: TestActor) =>
      http
        .patch("/api/v1/instance/settings")
        .set(who.auth)
        .send({ knowScriptFilesAllowed: true });
    await patch(owner).expect(403);
    const res = await patch(superAdmin).expect(200);
    expect(res.body.knowScriptFilesAllowed).toBe(true);
    const [entry] = await prisma.auditLog.findMany({
      where: {
        actorId: superAdmin.id,
        action: "InstanceSettings.SET_KNOW_FILE_TYPES",
      },
    });
    expect(entry).toMatchObject({
      oldValues: { knowScriptFilesAllowed: false },
      newValues: { knowScriptFilesAllowed: true },
    });
  });

  it("tells the web the enabled groups", async () => {
    const groups = async () =>
      (await http.get("/api/v1/auth/me").set(owner.auth).expect(200)).body.user
        .organization.knowFileGroups;
    expect(await groups()).toEqual([]);
    await allow(true, false);
    expect(await groups()).toEqual(["code"]);
  });

  describe("one file, for the viewer", () => {
    let editor: TestActor;
    let viewer: TestActor;
    let spaceManager: TestActor;
    let spaceId: string;
    let livePage: string;

    const read = (who: TestActor, id: string) =>
      http.get(api(`/documents/${id}`)).set(who.auth);
    const canWrite = async (who: TestActor, id: string) =>
      (await read(who, id).expect(200)).body.data.canWrite;

    beforeAll(async () => {
      const member = (name: string) =>
        createActor(app, name, "COLLABORATOR", owner.orgId);
      editor = await member("code-editor");
      viewer = await member("code-viewer");
      spaceManager = await member("code-manager");
      const space = await http
        .post(api("/spaces"))
        .set(owner.auth)
        .send({ name: "Shared code" })
        .expect(201);
      spaceId = space.body.data.id;
      for (const [who, role] of [
        [editor, "EDITOR"],
        [spaceManager, "MANAGER"],
      ] as const)
        await prisma.spaceAccess.create({
          data: { spaceId, userId: who.id, role, createdById: owner.id },
        });
      const page = await http
        .post(api(`/spaces/${spaceId}/pages`))
        .set(owner.auth)
        .send({ title: "Queries", status: "PUBLISHED" })
        .expect(201);
      livePage = page.body.data.id;
    });

    it("says who may write it: page files need edit, the space's own need manage", async () => {
      const onPage = await post(`/pages/${livePage}/documents`, "a.txt").expect(
        201,
      );
      const onSpace = await post(
        `/spaces/${spaceId}/documents`,
        "b.txt",
      ).expect(201);
      const [pageDoc, spaceDoc] = [onPage, onSpace].map((r) => r.body.data.id);

      expect(await canWrite(editor, pageDoc)).toBe(true);
      expect(await canWrite(viewer, pageDoc)).toBe(false);
      expect(await canWrite(editor, spaceDoc)).toBe(false);
      expect(await canWrite(spaceManager, spaceDoc)).toBe(true);
    });

    it("carries the current version, also after restoring an older one", async () => {
      const created = await create("notes.txt").expect(201);
      const { id, currentVersion } = created.body.data;
      await post(`/documents/${id}/versions`, "notes.txt").expect(201);
      expect(
        (await read(owner, id).expect(200)).body.data.currentVersion.version,
      ).toBe(2);
      await http
        .post(api(`/documents/${id}/versions/${currentVersion.id}/restore`))
        .set(owner.auth)
        .expect(200);
      expect((await read(owner, id).expect(200)).body.data).toMatchObject({
        id,
        name: "notes.txt",
        currentVersion: { id: currentVersion.id, version: 1 },
      });
    });

    it("says whether the instance still accepts the format", async () => {
      await allow(true, false);
      const py = (await create("main.py").expect(201)).body.data.id;
      const txt = (await create("notes.txt").expect(201)).body.data.id;
      const formatEnabled = async (id: string) =>
        (await read(owner, id).expect(200)).body.data.formatEnabled;
      expect(await formatEnabled(py)).toBe(true);
      await allow(false, true);
      expect(await formatEnabled(py)).toBe(false);
      expect(await formatEnabled(txt)).toBe(true);
    });

    it("hides it from other organizations and from who cannot see the draft", async () => {
      const outsider = await createActor(app, "code-outsider", "ADMIN");
      const draft = await http
        .post(api(`/spaces/${spaceId}/pages`))
        .set(owner.auth)
        .send({ title: "Draft", status: "DRAFT" })
        .expect(201);
      const doc = await post(
        `/pages/${draft.body.data.id}/documents`,
        "draft.txt",
      ).expect(201);
      await read(editor, doc.body.data.id).expect(200);
      await read(viewer, doc.body.data.id).expect(404);
      await read(outsider, doc.body.data.id).expect(404);
    });

    it("saves an edit as a new version, with the permissions of its owner", async () => {
      await allow(true, false);
      const outsider = await createActor(app, "code-outsider-2", "ADMIN");
      const save = (who: TestActor, doc: SavedDoc, content: string) =>
        post(
          `/documents/${doc.id}/versions`,
          doc.name,
          Buffer.from(content),
          who,
        ).field("baseVersionId", doc.currentVersion.id);
      const onPage: SavedDoc = (
        await post(`/pages/${livePage}/documents`, "consulta.sql").expect(201)
      ).body.data;
      const onSpace: SavedDoc = (
        await post(`/spaces/${spaceId}/documents`, "raiz.sql").expect(201)
      ).body.data;

      await save(viewer, onPage, "select 2\n").expect(403);
      await save(outsider, onPage, "select 2\n").expect(404);
      await save(editor, onSpace, "select 2\n").expect(403);
      const saved = await save(editor, onPage, "select 2\n").expect(201);

      const download = await http
        .get(
          api(
            `/documents/${onPage.id}/versions/${saved.body.data.id}/download`,
          ),
        )
        .set(viewer.auth)
        .expect(200);
      expect(download.text).toBe("select 2\n");
      expect(download.headers["content-disposition"]).toMatch(/^attachment/);
    });
  });
});
