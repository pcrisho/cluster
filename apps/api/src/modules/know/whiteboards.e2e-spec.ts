import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { AuthTokens } from "../auth/auth-tokens";
import { SessionService } from "../auth/session.service";
import { StorageService } from "../storage/storage.service";
import { createActor, createTestApp, TestActor } from "../../test-helpers";
import { sweepOrphanImages } from "./orphan-images";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
const SVG_FILE = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
);
const BMP = Buffer.concat([Buffer.from("BM"), Buffer.alloc(64)]);
const binary = (
  res: request.Response,
  cb: (err: Error | null, body: Buffer) => void,
) => {
  const chunks: Buffer[] = [];
  res.on("data", (c: Buffer) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};
const svg = (inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${inner}</svg>`;
const boardNode = (whiteboardId: string) => ({
  type: "whiteboard",
  attrs: { whiteboardId, title: "B", height: 400, previewRevision: 0 },
});

describe("KNOW whiteboards e2e", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let storage: StorageService;
  let http: ReturnType<typeof request>;
  let manager: TestActor; // manages every space it creates
  let viewer: TestActor; // implicit VIEWER of open spaces
  let outsider: TestActor; // another organization
  let spaceId: string;
  let docPageId: string;
  let boardId: string; // embedded in docPageId

  const api = (p: string) => `/api/v1/know${p}`;
  const mkPage = (body: object, a = manager) =>
    http
      .post(api(`/spaces/${spaceId}/pages`))
      .set(a.auth)
      .send(body);
  const mkBoard = (pageId: string, a = manager) =>
    http
      .post(api(`/pages/${pageId}/whiteboards`))
      .set(a.auth)
      .send({});
  const upload = (
    id: string,
    fileId: string,
    file = PNG,
    a = manager,
    contentType = "image/png",
    filename = "a.png",
  ) =>
    http
      .post(api(`/whiteboards/${id}/assets`))
      .set(a.auth)
      .field("fileId", fileId)
      .attach("file", file, { filename, contentType });
  const putPreview = (id: string, body: object, a = manager) =>
    http
      .put(api(`/whiteboards/${id}/preview`))
      .set(a.auth)
      .send(body);
  const keysUnder = async (id: string) =>
    (
      await storage.listObjects(
        `organizations/${manager.orgId}/whiteboards/${id}/`,
      )
    ).map((o) => o.name);
  const fileCookie = async (a: TestActor) => {
    const { session } = await app
      .get(SessionService)
      .create({ userId: a.id, superAdmin: false });
    const token = app
      .get(AuthTokens)
      .sign("file", { sub: a.id, sid: session.id }, 15 * 60);
    return `cluster_files=${token}`;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(SystemPrismaService);
    storage = app.get(StorageService);
    http = request(app.getHttpServer());
    manager = await createActor(app, "wb-mgr", "MANAGER");
    await prisma.userCapability.createMany({
      data: (["KNOW_SPACE_CREATE", "KNOW_SPACE_DELETE"] as const).map(
        (capability) => ({
          userId: manager.id,
          capability,
          grantedById: manager.id,
        }),
      ),
    });
    viewer = await createActor(app, "wb-viewer", "COLLABORATOR", manager.orgId);
    outsider = await createActor(app, "wb-out", "ADMIN");
    spaceId = (
      await http
        .post(api("/spaces"))
        .set(manager.auth)
        .send({ name: "Boards" })
        .expect(201)
    ).body.data.id;
    docPageId = (await mkPage({ title: "Doc" }).expect(201)).body.data.id;
    const created = await mkBoard(docPageId).expect(201);
    boardId = created.body.data.id;
  });

  afterAll(async () => app?.close());

  describe("whiteboard pages", () => {
    it("creates a WHITEBOARD page with its standalone board", async () => {
      const res = await mkPage({ title: "Flow", kind: "WHITEBOARD" }).expect(
        201,
      );
      expect(res.body.data.kind).toBe("WHITEBOARD");
      expect(res.body.data.icon).toBe("shapes");
      const boards = await prisma.whiteboard.findMany({
        where: { pageId: res.body.data.id },
      });
      expect(boards).toHaveLength(1);
      expect(boards[0].isStandalone).toBe(true);
      expect(res.body.data.whiteboardId).toBe(boards[0].id);
      // No TipTap version for a whiteboard page.
      expect(
        await prisma.pageVersion.count({ where: { pageId: res.body.data.id } }),
      ).toBe(0);

      const tree = await http
        .get(api(`/spaces/${spaceId}/pages`))
        .set(viewer.auth)
        .expect(200);
      const node = tree.body.data.find(
        (p: { id: string }) => p.id === res.body.data.id,
      );
      expect(node).toMatchObject({
        kind: "WHITEBOARD",
        whiteboardId: boards[0].id,
      });
      const page = await http
        .get(api(`/pages/${res.body.data.id}`))
        .set(viewer.auth)
        .expect(200);
      expect(page.body.data).toMatchObject({
        kind: "WHITEBOARD",
        whiteboardId: boards[0].id,
      });
    });

    it("refuses Markdown export, versions and embedded boards on a WHITEBOARD page", async () => {
      const id = (await mkPage({ title: "W", kind: "WHITEBOARD" }).expect(201))
        .body.data.id;
      const md = await http
        .get(api(`/pages/${id}/export`))
        .set(manager.auth)
        .expect(400);
      expect(md.body.code).toBe("PAGE_NOT_DOCUMENT");
      const version = await http
        .post(api(`/pages/${id}/versions`))
        .set(manager.auth)
        .send({ label: "v1" })
        .expect(400);
      expect(version.body.code).toBe("PAGE_NOT_DOCUMENT");
      const embedded = await mkBoard(id).expect(400);
      expect(embedded.body.code).toBe("PAGE_NOT_DOCUMENT");
    });

    it("documents still default to DOCUMENT", async () => {
      const res = await mkPage({ title: "Plain" }).expect(201);
      expect(res.body.data.kind).toBe("DOCUMENT");
      expect(res.body.data.whiteboardId).toBeUndefined();
    });
  });

  describe("embedded boards", () => {
    it("creates an embedded board for an editor and reads it", async () => {
      const board = await prisma.whiteboard.findUniqueOrThrow({
        where: { id: boardId },
      });
      expect(board).toMatchObject({ pageId: docPageId, isStandalone: false });
      const res = await http
        .get(api(`/whiteboards/${boardId}`))
        .set(viewer.auth)
        .expect(200);
      expect(res.body.data).toMatchObject({
        id: boardId,
        pageId: docPageId,
        isStandalone: false,
        previewRevision: 0,
        scene: { schemaVersion: 1, elements: [], files: {} },
      });
      expect(JSON.stringify(res.body)).not.toMatch(/"ydoc"/);
    });

    it("refuses viewers (403) and other organizations (404)", async () => {
      await mkBoard(docPageId, viewer).expect(403);
      await mkBoard(docPageId, outsider).expect(404);
      await http
        .get(api(`/whiteboards/${boardId}`))
        .set(outsider.auth)
        .expect(404);
    });

    it("hides the boards of a draft page from readers", async () => {
      const draft = (await mkPage({ title: "D", status: "DRAFT" }).expect(201))
        .body.data.id;
      const id = (await mkBoard(draft).expect(201)).body.data.id;
      await http
        .get(api(`/whiteboards/${id}`))
        .set(viewer.auth)
        .expect(404);
      await http
        .get(api(`/whiteboards/${id}`))
        .set(manager.auth)
        .expect(200);
    });

    it("rejects a page body that references another page's board", async () => {
      const other = (await mkPage({ title: "Other" }).expect(201)).body.data.id;
      const res = await mkPage({
        title: "Thief",
        content: { type: "doc", content: [boardNode(boardId)] },
      }).expect(400);
      expect(res.body.code).toBe("WHITEBOARD_NOT_IN_PAGE");
      // The live path: collab saving a body with a foreign board is refused.
      await http
        .put(`/api/v1/internal/collab/documents/know.page/${other}`)
        .set({ "X-Collab-Secret": process.env.COLLAB_INTERNAL_SECRET ?? "" })
        .send({
          ydoc: Buffer.from([1]).toString("base64"),
          fields: {
            body: { type: "doc", content: [boardNode(boardId)] },
            title: "t",
          },
          editors: [],
        })
        .expect(422);
      // Its own board is fine.
      await http
        .put(`/api/v1/internal/collab/documents/know.page/${docPageId}`)
        .set({ "X-Collab-Secret": process.env.COLLAB_INTERNAL_SECRET ?? "" })
        .send({
          ydoc: Buffer.from([1]).toString("base64"),
          fields: {
            body: { type: "doc", content: [boardNode(boardId)] },
            title: "Doc",
          },
          editors: [],
        })
        .expect(204);
    });
  });

  describe("assets", () => {
    it("stores a PNG under the board's folder and serves it to readers", async () => {
      const res = await upload(boardId, "file-1").expect(201);
      expect(res.body.data).toMatchObject({
        fileId: "file-1",
        mimetype: "image/png",
        size: PNG.length,
      });
      // Same fileId again (a reconnecting client) is not an error.
      await upload(boardId, "file-1").expect(201);
      expect(
        await prisma.whiteboardAsset.count({
          where: { whiteboardId: boardId },
        }),
      ).toBe(1);
      expect(await keysUnder(boardId)).toEqual([
        `organizations/${manager.orgId}/whiteboards/${boardId}/assets/file-1.png`,
      ]);

      const got = await http
        .get(api(`/whiteboards/${boardId}/assets/file-1`))
        .set(viewer.auth)
        .buffer(true)
        .parse(binary)
        .expect(200);
      expect(got.headers["content-type"]).toBe("image/png");
      expect(got.headers["content-security-policy"]).toMatch(/sandbox/);
      expect(got.headers["x-content-type-options"]).toBe("nosniff");
      expect(Buffer.compare(got.body as Buffer, PNG)).toBe(0);
      await http
        .get(api(`/whiteboards/${boardId}/assets/missing`))
        .set(viewer.auth)
        .expect(404);
      await http
        .get(api(`/whiteboards/${boardId}/assets/file-1`))
        .set(outsider.auth)
        .expect(404);
    });

    it("never serves board objects through /files", async () => {
      await http
        .get(
          `/api/v1/files/organizations/${manager.orgId}/whiteboards/${boardId}/assets/file-1.png`,
        )
        .set(manager.auth)
        .expect(404);
    });

    it("refuses SVG, BMP, a bad fileId, viewers and other organizations", async () => {
      await upload(
        boardId,
        "svg",
        SVG_FILE,
        manager,
        "image/svg+xml",
        "a.svg",
      ).expect(400);
      await upload(boardId, "bmp", BMP, manager, "image/bmp", "a.bmp").expect(
        400,
      );
      await upload(boardId, "../evil").expect(400);
      await upload(boardId, "v", PNG, viewer).expect(403);
      await upload(boardId, "o", PNG, outsider).expect(404);
    });

    it("refuses an image over 10 MB", async () => {
      const big = Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024)]);
      const res = await upload(boardId, "big", big).expect(413);
      expect(res.body.code).toBe("WHITEBOARD_IMAGE_TOO_LARGE");
    });
  });

  describe("previews", () => {
    it("sanitizes, stores and serves light and dark previews", async () => {
      await http
        .get(api(`/whiteboards/${boardId}/preview?theme=light`))
        .set(viewer.auth)
        .expect(404);
      const res = await putPreview(boardId, {
        lightSvg: svg(
          '<script>alert(1)</script><rect width="5" height="5" onload="alert(2)"/><foreignObject><div>x</div></foreignObject><a href="javascript:alert(3)"><text>hi</text></a>',
        ),
        darkSvg: svg('<rect width="5" height="5" fill="#000"/>'),
      }).expect(200);
      expect(res.body.data.previewRevision).toBe(1);

      const light = await http
        .get(api(`/whiteboards/${boardId}/preview?theme=light&v=1`))
        .set(viewer.auth)
        .buffer(true)
        .parse(binary)
        .expect(200);
      const text = (light.body as Buffer).toString();
      expect(light.headers["content-type"]).toMatch(/^image\/svg\+xml/);
      expect(light.headers["content-security-policy"]).toMatch(/sandbox/);
      expect(light.headers["cache-control"]).toMatch(/immutable/);
      expect(text).toMatch(/<rect/);
      expect(text).toMatch(/hi/);
      expect(text).not.toMatch(/script|onload|foreignObject|javascript:/i);

      // <img> sends the file cookie, not a bearer token.
      const dark = await http
        .get(api(`/whiteboards/${boardId}/preview?theme=dark`))
        .set("Cookie", await fileCookie(viewer))
        .expect(200);
      expect(dark.headers["cache-control"]).not.toMatch(/immutable/);
    });

    it("refuses non-SVG previews, viewers and other organizations", async () => {
      await putPreview(boardId, {
        lightSvg: "<html/>",
        darkSvg: svg(""),
      }).expect(400);
      await putPreview(boardId, { lightSvg: "<svg", darkSvg: svg("") }).expect(
        400,
      );
      await putPreview(
        boardId,
        { lightSvg: svg(""), darkSvg: svg("") },
        viewer,
      ).expect(403);
      await putPreview(
        boardId,
        { lightSvg: svg(""), darkSvg: svg("") },
        outsider,
      ).expect(404);
      await http
        .get(api(`/whiteboards/${boardId}/preview?theme=light`))
        .set(outsider.auth)
        .expect(404);
    });
  });

  describe("cleanup", () => {
    it("deletes a page's boards and their objects with the page", async () => {
      const pageId = (await mkPage({ title: "Gone" }).expect(201)).body.data.id;
      const id = (await mkBoard(pageId).expect(201)).body.data.id;
      await upload(id, "f").expect(201);
      await putPreview(id, { lightSvg: svg(""), darkSvg: svg("") }).expect(200);
      expect(await keysUnder(id)).toHaveLength(3);
      await http
        .delete(api(`/pages/${pageId}`))
        .set(manager.auth)
        .expect(200);
      expect(await prisma.whiteboard.count({ where: { id } })).toBe(0);
      expect(await keysUnder(id)).toEqual([]);
    });

    it("sweeps embedded boards no page body or version shows, and keeps the rest", async () => {
      const pageId = (await mkPage({ title: "Swept" }).expect(201)).body.data
        .id;
      const dropped = (await mkBoard(pageId).expect(201)).body.data.id;
      const kept = (await mkBoard(pageId).expect(201)).body.data.id;
      await upload(dropped, "f").expect(201);
      await upload(kept, "f").expect(201);
      const longAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
      await prisma.page.update({
        where: { id: pageId },
        data: {
          content: { type: "doc", content: [boardNode(kept)] },
          updatedAt: longAgo,
        },
      });
      await prisma.whiteboard.updateMany({
        where: { pageId },
        data: { createdAt: longAgo },
      });
      const prefix = `organizations/${manager.orgId}/`;
      const listed = await sweepOrphanImages(prisma, storage, {
        apply: false,
        prefix,
      });
      expect(listed).toContain(
        `organizations/${manager.orgId}/whiteboards/${dropped}/assets/f.png`,
      );
      expect(listed.join()).not.toContain(kept);
      await sweepOrphanImages(prisma, storage, { apply: true, prefix });
      expect(await prisma.whiteboard.count({ where: { id: dropped } })).toBe(0);
      expect(await prisma.whiteboard.count({ where: { id: kept } })).toBe(1);
      expect(await keysUnder(dropped)).toEqual([]);
      expect(await keysUnder(kept)).toHaveLength(1);
    });

    it("deletes every board's objects with the space", async () => {
      const space = (
        await http
          .post(api("/spaces"))
          .set(manager.auth)
          .send({ name: "Doomed" })
          .expect(201)
      ).body.data.id;
      const page = (
        await http
          .post(api(`/spaces/${space}/pages`))
          .set(manager.auth)
          .send({ title: "W", kind: "WHITEBOARD" })
          .expect(201)
      ).body.data;
      await upload(page.whiteboardId, "f").expect(201);
      await http
        .delete(api(`/spaces/${space}`))
        .set(manager.auth)
        .expect(200);
      expect(await keysUnder(page.whiteboardId)).toEqual([]);
      expect(
        await prisma.whiteboard.count({ where: { id: page.whiteboardId } }),
      ).toBe(0);
    });
  });
});
