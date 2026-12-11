import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { createActor, createTestApp, TestActor } from "../../test-helpers";

const docWithMentions = (
  mentions: Array<{ id: string; spaceId: string; label: string }>,
) => ({
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: mentions.map((m) => ({
        type: "pageMention",
        attrs: { id: m.id, spaceId: m.spaceId, label: m.label },
      })),
    },
  ],
});

describe("Page backlinks and live resolve e2e", () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let admin: TestActor;
  let reader: TestActor;
  let outsider: TestActor;
  let openSpace: string;
  let secretSpace: string;
  let targetPage: string;
  let publishedLinker: string;
  let draftLinker: string;
  let secretLinker: string;

  const api = (p: string) => `/api/v1/know${p}`;

  const mkSpace = async (a: TestActor, name: string, restricted = false) =>
    (
      await http
        .post(api("/spaces"))
        .set(a.auth)
        .send({ name, restricted })
        .expect(201)
    ).body.data.id as string;

  const mkPage = async (
    space: string,
    payload: { title: string; status?: string; content?: unknown },
  ) =>
    (
      await http
        .post(api(`/spaces/${space}/pages`))
        .set(admin.auth)
        .send(payload)
        .expect(201)
    ).body.data.id as string;

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());

    admin = await createActor(app, "plinks-admin", "ADMIN");
    reader = await createActor(app, "plinks-rd", "COLLABORATOR", admin.orgId);
    outsider = await createActor(app, "plinks-out", "ADMIN");

    openSpace = await mkSpace(admin, "Open Handbook", false);
    secretSpace = await mkSpace(admin, "Secret Notes", true);

    targetPage = await mkPage(openSpace, {
      title: "Architecture",
      status: "PUBLISHED",
    });

    const linkToTarget = docWithMentions([
      { id: targetPage, spaceId: openSpace, label: "Architecture" },
    ]);

    publishedLinker = await mkPage(openSpace, {
      title: "Onboarding Guide",
      status: "PUBLISHED",
      content: linkToTarget,
    });
    draftLinker = await mkPage(openSpace, {
      title: "Draft RFC",
      status: "DRAFT",
      content: linkToTarget,
    });
    secretLinker = await mkPage(secretSpace, {
      title: "Private Spec",
      status: "PUBLISHED",
      content: linkToTarget,
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it("returns backlinks filtered by space access and draft visibility", async () => {
    const adminRes = await http
      .get(api(`/pages/${targetPage}/backlinks`))
      .set(admin.auth)
      .expect(200);
    const adminIds = (adminRes.body.data as Array<{ id: string }>).map(
      (p) => p.id,
    );
    expect(adminIds).toEqual(
      expect.arrayContaining([publishedLinker, draftLinker, secretLinker]),
    );

    const readerRes = await http
      .get(api(`/pages/${targetPage}/backlinks`))
      .set(reader.auth)
      .expect(200);
    const readerIds = (readerRes.body.data as Array<{ id: string }>).map(
      (p) => p.id,
    );
    expect(readerIds).toEqual([publishedLinker]);
  });

  it("blocks cross-organization access to backlinks", async () => {
    await http
      .get(api(`/pages/${targetPage}/backlinks`))
      .set(outsider.auth)
      .expect(404);
  });

  it("resolves live page metadata only for pages the caller may read", async () => {
    const ids = [targetPage, draftLinker, secretLinker, "not-a-uuid"].join(",");

    const adminRes = await http
      .get(api("/pages/resolve"))
      .query({ ids })
      .set(admin.auth)
      .expect(200);
    expect(
      (adminRes.body.data as Array<{ id: string }>).map((p) => p.id),
    ).toEqual(expect.arrayContaining([targetPage, draftLinker, secretLinker]));

    const readerRes = await http
      .get(api("/pages/resolve"))
      .query({ ids })
      .set(reader.auth)
      .expect(200);
    expect(
      (readerRes.body.data as Array<{ id: string }>).map((p) => p.id),
    ).toEqual([targetPage]);

    const outsiderRes = await http
      .get(api("/pages/resolve"))
      .query({ ids })
      .set(outsider.auth)
      .expect(200);
    expect(outsiderRes.body.data).toEqual([]);
  });

  it("filters out drafts when publishedOnly=true on pages/search", async () => {
    const allRes = await http
      .get(api("/pages/search"))
      .query({ spaceId: openSpace })
      .set(admin.auth)
      .expect(200);
    const allIds = (allRes.body.data as Array<{ id: string }>).map((p) => p.id);
    expect(allIds).toContain(draftLinker);

    const pubRes = await http
      .get(api("/pages/search"))
      .query({ spaceId: openSpace, publishedOnly: "true" })
      .set(admin.auth)
      .expect(200);
    const pubIds = (pubRes.body.data as Array<{ id: string }>).map((p) => p.id);
    expect(pubIds).toEqual(
      expect.arrayContaining([targetPage, publishedLinker]),
    );
    expect(pubIds).not.toContain(draftLinker);
  });
});
