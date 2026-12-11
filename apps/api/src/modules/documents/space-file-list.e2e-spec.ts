import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { createActor, createTestApp, TestActor } from "../../test-helpers";

const pdf = Buffer.from("%PDF-1.4\nlist\n");

describe("Files of a space e2e", () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let admin: TestActor;
  let reader: TestActor; // implicit VIEWER of open spaces
  let outsider: TestActor;

  const api = (p: string) => `/api/v1/know${p}`;
  const mkSpace = async (name: string, restricted = false) =>
    (
      await http
        .post(api("/spaces"))
        .set(admin.auth)
        .send({ name, restricted })
        .expect(201)
    ).body.data.id as string;
  const mkPage = async (space: string, title: string, status?: string) =>
    (
      await http
        .post(api(`/spaces/${space}/pages`))
        .set(admin.auth)
        .send({ title, status })
        .expect(201)
    ).body.data.id as string;
  const upload = async (path: string, filename: string) =>
    (
      await http
        .post(api(path))
        .set(admin.auth)
        .attach("file", pdf, { filename, contentType: "application/pdf" })
        .expect(201)
    ).body.data.id as string;
  const list = (a: TestActor, space: string) =>
    http.get(api(`/spaces/${space}/files`)).set(a.auth);

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    admin = await createActor(app, "files-admin", "ADMIN");
    reader = await createActor(app, "files-rd", "COLLABORATOR", admin.orgId);
    outsider = await createActor(app, "files-out", "ADMIN");
  });

  afterAll(async () => app?.close());

  it("returns the space's files and its pages' files, by name, saying which page", async () => {
    const space = await mkSpace("List");
    const page = await mkPage(space, "p");
    const child = await mkPage(space, "child");
    const rootDoc = await upload(`/spaces/${space}/documents`, "b-root.pdf");
    const pageDoc = await upload(`/pages/${page}/documents`, "a-page.pdf");
    const childDoc = await upload(`/pages/${child}/documents`, "c-child.pdf");
    const other = await mkSpace("Not this one");
    await upload(`/spaces/${other}/documents`, "elsewhere.pdf");

    const res = await list(reader, space).expect(200);
    expect(
      res.body.data.map((d: { id: string; pageId: string | null }) => [
        d.id,
        d.pageId,
      ]),
    ).toEqual([
      [pageDoc, page],
      [rootDoc, null],
      [childDoc, child],
    ]);
    expect(res.body.data[0].currentVersion).toMatchObject({
      mimetype: "application/pdf",
    });
    expect(res.body.data[0].updatedBy).toEqual({
      firstName: expect.any(String),
      lastName: expect.any(String),
    });
  });

  it("hides the files of drafts from readers, not from editors", async () => {
    const space = await mkSpace("Drafts");
    const draft = await mkPage(space, "draft", "DRAFT");
    const doc = await upload(`/pages/${draft}/documents`, "secret.pdf");

    expect((await list(reader, space).expect(200)).body.data).toEqual([]);
    const ids = (await list(admin, space).expect(200)).body.data.map(
      (d: { id: string }) => d.id,
    );
    expect(ids).toEqual([doc]);
  });

  it("a restricted space without access and another organization get 404", async () => {
    const space = await mkSpace("Restricted", true);
    await upload(`/spaces/${space}/documents`, "r.pdf");
    await list(reader, space).expect(404);
    await list(outsider, space).expect(404);
  });
});
