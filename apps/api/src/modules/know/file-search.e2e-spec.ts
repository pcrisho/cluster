import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { createActor, createTestApp, TestActor } from "../../test-helpers";

const pdf = Buffer.from("%PDF-1.4\nsearch\n");

describe("Searching files e2e", () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let admin: TestActor;
  let reader: TestActor; // implicit VIEWER of open spaces
  let outsider: TestActor;
  let open: string;
  let restricted: string;
  let page: string;

  const api = (p: string) => `/api/v1/know${p}`;
  const mkSpace = async (a: TestActor, name: string, restricted = false) =>
    (
      await http
        .post(api("/spaces"))
        .set(a.auth)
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
  const upload = async (a: TestActor, path: string, filename: string) =>
    (
      await http
        .post(api(path))
        .set(a.auth)
        .attach("file", pdf, { filename, contentType: "application/pdf" })
        .expect(201)
    ).body.data.id as string;
  const search = (a: TestActor, q: string, spaceId?: string) =>
    http
      .get(api("/search/files"))
      .query(spaceId ? { q, spaceId } : { q })
      .set(a.auth);
  const ids = (res: request.Response) =>
    res.body.data.map((d: { id: string }) => d.id).sort();

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    admin = await createActor(app, "fsearch-admin", "ADMIN");
    reader = await createActor(app, "fsearch-rd", "COLLABORATOR", admin.orgId);
    outsider = await createActor(app, "fsearch-out", "ADMIN");
    open = await mkSpace(admin, "Search open");
    restricted = await mkSpace(admin, "Search restricted", true);
    page = await mkPage(open, "Safety");
  });

  afterAll(async () => app?.close());

  it("finds files by name, case-insensitive, with where they are", async () => {
    const onPage = await upload(
      admin,
      `/pages/${page}/documents`,
      "PPE-Form.pdf",
    );
    const onSpace = await upload(
      admin,
      `/spaces/${open}/documents`,
      "ppe-policy.pdf",
    );
    await upload(admin, `/pages/${page}/documents`, "unrelated.pdf");

    const res = await search(reader, "ppe").expect(200);
    expect(ids(res)).toEqual([onPage, onSpace].sort());
    const found = res.body.data.find((d: { id: string }) => d.id === onPage);
    expect(found).toMatchObject({
      name: "PPE-Form.pdf",
      mimetype: "application/pdf",
      pageId: page,
      pageTitle: "Safety",
      spaceId: open,
      spaceName: "Search open",
    });
    expect(found.versionId).toEqual(expect.any(String));
  });

  it("a reader finds nothing in drafts or in restricted spaces; an admin does", async () => {
    const draft = await mkPage(open, "Draft", "DRAFT");
    const inDraft = await upload(
      admin,
      `/pages/${draft}/documents`,
      "hidden-draft.pdf",
    );
    const inRestricted = await upload(
      admin,
      `/spaces/${restricted}/documents`,
      "hidden-restricted.pdf",
    );
    const restrictedPage = await mkPage(restricted, "r");
    const inRestrictedPage = await upload(
      admin,
      `/pages/${restrictedPage}/documents`,
      "hidden-page.pdf",
    );

    expect(ids(await search(reader, "hidden").expect(200))).toEqual([]);
    expect(ids(await search(admin, "hidden").expect(200))).toEqual(
      [inDraft, inRestricted, inRestrictedPage].sort(),
    );
  });

  it("narrows to one space", async () => {
    const other = await mkSpace(admin, "Search other");
    const here = await upload(admin, `/spaces/${open}/documents`, "narrow.pdf");
    const herePage = await upload(
      admin,
      `/pages/${page}/documents`,
      "narrow-page.pdf",
    );
    await upload(admin, `/spaces/${other}/documents`, "narrow-elsewhere.pdf");
    expect(ids(await search(admin, "narrow", open).expect(200))).toEqual(
      [here, herePage].sort(),
    );
  });

  it("another organization finds nothing, and an empty query is refused", async () => {
    await upload(admin, `/spaces/${open}/documents`, "orgonly.pdf");
    const theirs = await mkSpace(outsider, "Theirs");
    const their = await upload(
      outsider,
      `/spaces/${theirs}/documents`,
      "orgonly-theirs.pdf",
    );
    expect(ids(await search(outsider, "orgonly").expect(200))).toEqual([their]);
    await search(admin, "").expect(400);
  });
});
