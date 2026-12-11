import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { createActor, createTestApp, TestActor } from "../../test-helpers";

const SECRET = "test-collab-secret-".repeat(4);
const b64 = (bytes: number[]) => Buffer.from(bytes).toString("base64");
const text = (id: string, value: string, extra: object = {}) => ({
  id,
  type: "text",
  version: 1,
  versionNonce: 1,
  isDeleted: false,
  text: value,
  ...extra,
});
const scene = (...elements: object[]) => ({
  schemaVersion: 1,
  elements,
  files: {},
});

/** What apps/collab calls for `know.whiteboard` documents, through the internal endpoints. */
describe("KNOW whiteboard collab e2e", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let http: ReturnType<typeof request>;
  let previousSecret: string | undefined;
  let manager: TestActor;
  let viewer: TestActor;
  let outsider: TestActor;
  let spaceId: string;

  const asCollab = { "X-Collab-Secret": SECRET };
  const url = (id: string, suffix = "") =>
    `/api/v1/internal/collab/documents/know.whiteboard/${id}${suffix}`;
  const store = (id: string, fields: object, editors: string[] = []) =>
    http
      .put(url(id))
      .set(asCollab)
      .send({ ydoc: b64([7, 7]), fields, editors });
  const authorize = (userId: string, id: string) =>
    http
      .post("/api/v1/internal/collab/authorize-user")
      .set(asCollab)
      .send({ userId, documentName: `know.whiteboard:${id}` });
  const api = (p: string) => `/api/v1/know${p}`;

  beforeAll(async () => {
    previousSecret = process.env.COLLAB_INTERNAL_SECRET;
    process.env.COLLAB_INTERNAL_SECRET = SECRET;
    app = await createTestApp();
    prisma = app.get(SystemPrismaService);
    http = request(app.getHttpServer());
    manager = await createActor(app, "wbc-mgr", "MANAGER");
    await prisma.userCapability.create({
      data: {
        userId: manager.id,
        capability: "KNOW_SPACE_CREATE",
        grantedById: manager.id,
      },
    });
    viewer = await createActor(
      app,
      "wbc-viewer",
      "COLLABORATOR",
      manager.orgId,
    );
    outsider = await createActor(app, "wbc-out", "ADMIN");
    spaceId = (
      await http
        .post(api("/spaces"))
        .set(manager.auth)
        .send({ name: "Live boards" })
        .expect(201)
    ).body.data.id;
  });

  afterAll(async () => {
    if (previousSecret === undefined) delete process.env.COLLAB_INTERNAL_SECRET;
    else process.env.COLLAB_INTERNAL_SECRET = previousSecret;
    await app?.close();
  });

  const whiteboardPage = async (title = "Board") =>
    (
      await http
        .post(api(`/spaces/${spaceId}/pages`))
        .set(manager.auth)
        .send({ title, kind: "WHITEBOARD" })
        .expect(201)
    ).body.data as { id: string; whiteboardId: string };

  it("authorizes editors to write, readers to read and others not at all", async () => {
    const { whiteboardId } = await whiteboardPage();
    expect(
      (await authorize(manager.id, whiteboardId).expect(200)).body.mode,
    ).toBe("WRITE");
    expect(
      (await authorize(viewer.id, whiteboardId).expect(200)).body.mode,
    ).toBe("READ");
    await authorize(outsider.id, whiteboardId).expect(404);
  });

  it("refuses the rich-text collab of a whiteboard page", async () => {
    const page = await whiteboardPage();
    await http
      .post("/api/v1/internal/collab/authorize-user")
      .set(asCollab)
      .send({ userId: manager.id, documentName: `know.page:${page.id}` })
      .expect(404);
    await http
      .get(`/api/v1/internal/collab/documents/know.page/${page.id}`)
      .set(asCollab)
      .expect(404);
  });

  it("loads the empty scene and the page title, then seeds once", async () => {
    const { whiteboardId } = await whiteboardPage("Seeded");
    const loaded = await http.get(url(whiteboardId)).set(asCollab).expect(200);
    expect(loaded.body).toEqual({
      ydoc: null,
      revision: 0,
      fields: { body: scene(), title: "Seeded" },
    });
    const seeds = await Promise.all([
      http
        .put(url(whiteboardId, "/seed"))
        .set(asCollab)
        .send({ ydoc: b64([1]) }),
      http
        .put(url(whiteboardId, "/seed"))
        .set(asCollab)
        .send({ ydoc: b64([2]) }),
    ]);
    expect(seeds.map((r) => r.status).sort()).toEqual([204, 409]);
    const board = await prisma.whiteboard.findUniqueOrThrow({
      where: { id: whiteboardId },
      omit: { ydoc: false },
    });
    expect(board.ydocRevision).toBe(1);
  });

  it("stores the scene, the live title and the search text, and search finds it", async () => {
    const page = await whiteboardPage("Old");
    await store(
      page.whiteboardId,
      {
        body: scene(
          text("a", "Quarterly zebracorn roadmap"),
          text("b", "erased", { isDeleted: true }),
        ),
        title: "Roadmap board",
      },
      [manager.id],
    ).expect(204);
    const board = await prisma.whiteboard.findUniqueOrThrow({
      where: { id: page.whiteboardId },
    });
    expect(board.searchText).toBe("Quarterly zebracorn roadmap");
    expect(board.lastEditedById).toBe(manager.id);
    const row = await prisma.page.findUniqueOrThrow({ where: { id: page.id } });
    expect(row.title).toBe("Roadmap board");
    expect(row.searchText).toContain("zebracorn");

    const found = await http
      .get(api("/search?q=zebracorn"))
      .set(viewer.auth)
      .expect(200);
    expect(JSON.stringify(found.body)).toContain(page.id);
  });

  it("keeps an embedded board's text searchable after the page body is saved", async () => {
    const pageId = (
      await http
        .post(api(`/spaces/${spaceId}/pages`))
        .set(manager.auth)
        .send({ title: "Doc with board" })
        .expect(201)
    ).body.data.id;
    const boardId = (
      await http
        .post(api(`/pages/${pageId}/whiteboards`))
        .set(manager.auth)
        .send({})
        .expect(201)
    ).body.data.id;
    const body = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "intro" }] },
        {
          type: "whiteboard",
          attrs: {
            whiteboardId: boardId,
            title: "",
            height: 400,
            previewRevision: 0,
          },
        },
      ],
    };
    await http
      .put(`/api/v1/internal/collab/documents/know.page/${pageId}`)
      .set(asCollab)
      .send({
        ydoc: b64([1]),
        fields: { body, title: "Doc with board" },
        editors: [],
      })
      .expect(204);
    await store(boardId, {
      body: scene(text("t", "platypusgate")),
      title: "",
    }).expect(204);
    expect(
      (await prisma.page.findUniqueOrThrow({ where: { id: pageId } }))
        .searchText,
    ).toBe("intro platypusgate");
    // Saving the body again keeps the board's text.
    await http
      .put(`/api/v1/internal/collab/documents/know.page/${pageId}`)
      .set(asCollab)
      .send({
        ydoc: b64([2]),
        fields: { body, title: "Doc with board" },
        editors: [],
      })
      .expect(204);
    expect(
      (await prisma.page.findUniqueOrThrow({ where: { id: pageId } }))
        .searchText,
    ).toBe("intro platypusgate");
  });

  it("rejects a scene with an embedded dataURL or too many elements (422)", async () => {
    const { whiteboardId } = await whiteboardPage();
    await store(whiteboardId, {
      body: {
        schemaVersion: 1,
        elements: [],
        files: {
          f: {
            id: "f",
            mimeType: "image/png",
            dataURL: "data:image/png;base64,AA",
          },
        },
      },
      title: "x",
    }).expect(422);
    await store(whiteboardId, {
      body: scene(
        ...Array.from({ length: 5001 }, (_, i) => text(`e${i}`, "x")),
      ),
      title: "x",
    }).expect(422);
    await store(whiteboardId, { body: scene(), title: "two\nlines" }).expect(
      422,
    );
  });

  it("answers 404 for a board that does not exist", async () => {
    await http
      .get(url("00000000-0000-4000-8000-000000000000"))
      .set(asCollab)
      .expect(404);
  });
});
