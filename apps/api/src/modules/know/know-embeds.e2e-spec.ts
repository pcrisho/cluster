import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { createActor, createTestApp, TestActor } from "../../test-helpers";

const YT = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const FIGMA = "https://www.figma.com/design/AbCdEf1234567890/Flows?node-id=1-2";

const embed = (attrs: Record<string, unknown>) => ({
  type: "embed",
  attrs: { provider: "youtube", url: YT, ...attrs },
});
const doc = (...content: object[]) => ({
  type: "doc",
  content: [...content, { type: "paragraph" }],
});

describe("KNOW embeds e2e", () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let manager: TestActor;
  let space: string;

  const api = (p: string) => `/api/v1/know${p}`;
  const asCollab = {
    "X-Collab-Secret": process.env.COLLAB_INTERNAL_SECRET ?? "",
  };
  const store = (kind: "know.page" | "know.space", id: string, body: object) =>
    http
      .put(`/api/v1/internal/collab/documents/${kind}/${id}`)
      .set(asCollab)
      .send({
        ydoc: Buffer.from([1]).toString("base64"),
        fields: { body, title: "t" },
        editors: [],
      });
  const mkPage = (content: object, title = "Embeds") =>
    http
      .post(api(`/spaces/${space}/pages`))
      .set(manager.auth)
      .send({ title, status: "PUBLISHED", content });

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    manager = await createActor(app, "embed-mgr", "MANAGER");
    await app.get(SystemPrismaService).userCapability.create({
      data: {
        userId: manager.id,
        capability: "KNOW_SPACE_CREATE",
        grantedById: manager.id,
      },
    });
    space = (
      await http
        .post(api("/spaces"))
        .set(manager.auth)
        .send({ name: "Embeds" })
        .expect(201)
    ).body.data.id;
  });

  afterAll(async () => app?.close());

  it("creates a page with embeds and reads them back", async () => {
    const content = doc(
      embed({ caption: "Intro", width: 60 }),
      embed({ provider: "figma", url: FIGMA, height: 600 }),
    );
    const created = await mkPage(content).expect(201);
    const page = await http
      .get(api(`/pages/${created.body.data.id}`))
      .set(manager.auth)
      .expect(200);
    expect(page.body.data.content.content.slice(0, 2)).toEqual([
      {
        type: "embed",
        attrs: { provider: "youtube", url: YT, caption: "Intro", width: 60 },
      },
      { type: "embed", attrs: { provider: "figma", url: FIGMA, height: 600 } },
    ]);
  });

  it.each([
    [
      "a host outside the allowlist",
      embed({ url: "https://evil.example.com/embed/x" }),
    ],
    [
      "an http URL",
      embed({ url: "http://www.youtube.com/watch?v=dQw4w9WgXcQ" }),
    ],
    ["a URL with a newline", embed({ url: "https://youtu.be/dQw4w\n9WgXcQ" })],
    ["a javascript: URL", embed({ url: "javascript:alert(1)" })],
    ["a provider that does not match the URL", embed({ provider: "vimeo" })],
    ["a stored iframe src", embed({ src: "https://evil.example.com" })],
    ["a width out of range", embed({ width: 5 })],
    [
      "a height out of range",
      embed({ provider: "figma", url: FIGMA, height: 2000 }),
    ],
  ])("refuses to create a page with %s (400)", async (_label, node) => {
    await mkPage(doc(node)).expect(400);
  });

  it("refuses a video block (GROW lessons only) in a page and in live content", async () => {
    const video = {
      type: "video",
      attrs: {
        key: `organizations/${manager.orgId}/grow/x/3f2b7c9e-1a4d-4b8e-9c2a-5d6e7f8a9b0c.mp4`,
        name: "Clip.mp4",
        size: 10,
      },
    };
    await mkPage(doc(video)).expect(400);
    const id = (await mkPage(doc()).expect(201)).body.data.id;
    await store("know.page", id, doc(video)).expect(422);
  });

  it("stores live page content with an embed and refuses an invalid one with 422", async () => {
    const id = (await mkPage(doc()).expect(201)).body.data.id;
    await store("know.page", id, doc(embed({ caption: "Live" }))).expect(204);
    await store(
      "know.page",
      id,
      doc(embed({ url: "https://evil.example.com/x" })),
    ).expect(422);
    const page = await http
      .get(api(`/pages/${id}`))
      .set(manager.auth)
      .expect(200);
    expect(page.body.data.content.content[0].attrs.caption).toBe("Live");
  });

  it("stores a space description with an embed and refuses an invalid one with 422", async () => {
    await store("know.space", space, doc(embed({}))).expect(204);
    await store("know.space", space, doc(embed({ provider: "loom" }))).expect(
      422,
    );
  });

  it("exports embeds to Markdown as links and names them in lost", async () => {
    const id = (
      await mkPage(
        doc(
          embed({ caption: "Intro" }),
          embed({ provider: "figma", url: FIGMA }),
        ),
        "Export",
      ).expect(201)
    ).body.data.id;
    const res = await http
      .get(api(`/pages/${id}/export`))
      .set(manager.auth)
      .expect(200);
    expect(res.body.data.markdown).toBe(
      `# Export\n\n[Intro](${YT})\n\n[Figma](${FIGMA})\n`,
    );
    expect(res.body.data.lost).toEqual(["embed"]);
  });
});
