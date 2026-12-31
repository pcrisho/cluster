import { INestApplication } from "@nestjs/common";
import { SystemPrismaService } from "../../../prisma/system-prisma.service";
import {
  createActor,
  createTestApp,
  type TestActor,
} from "../../../test-helpers";
import {
  connectAgent,
  createToken,
  enableAgents,
  type TestAgent,
} from "../../agents/agent-harness";

const p = (text: string) => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});
const doc = (...content: object[]) => ({ type: "doc", content });
const mention = (id: string, label: string) => ({
  type: "paragraph",
  content: [{ type: "pageMention", attrs: { id, label } }],
});

/** docs/specs/mcp/know-agents R-18 to R-21: each read tool against another organization, a hidden space, a draft and a space limit. */
describe("KNOW agent read tools e2e", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let admin: TestActor;
  let viewer: TestActor;
  let asAdmin: TestAgent;
  let asViewer: TestAgent;
  let asLimited: TestAgent;
  let asOutsider: TestAgent;
  let handbook: string;
  let secret: string;
  const page: Record<string, string> = {};

  const mkSpace = async (name: string, restricted: boolean, by: TestActor) =>
    (
      await prisma.space.create({
        data: {
          name,
          restricted,
          organizationId: by.orgId,
          createdBy: by.id,
          descriptionContent: doc(p(`About ${name}`)),
        },
      })
    ).id;
  const mkPage = async (
    key: string,
    spaceId: string,
    content: object,
    over: object = {},
  ) => {
    const row = await prisma.page.create({
      data: {
        spaceId,
        title: key,
        status: "PUBLISHED",
        icon: "file-text",
        authorId: admin.id,
        content,
        searchText: JSON.stringify(content),
        ...over,
      },
    });
    page[key] = row.id;
  };
  const agentFor = async (who: TestActor, spaceIds: string[] | null = null) =>
    connectAgent(app, (await createToken(app, who, { spaceIds })).token);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(SystemPrismaService);
    admin = await createActor(app, "kr-admin", "ADMIN");
    viewer = await createActor(app, "kr-viewer", "COLLABORATOR", admin.orgId);
    const outsider = await createActor(app, "kr-outsider", "ADMIN");
    await enableAgents(prisma, admin.orgId, outsider.orgId);
    await prisma.userCapability.create({
      data: {
        userId: viewer.id,
        organizationId: admin.orgId,
        capability: "KNOW_AGENT_CONNECT",
        grantedById: admin.id,
      },
    });
    handbook = await mkSpace("Handbook", false, admin);
    secret = await mkSpace("Zebra payroll", true, admin);
    await mkPage("Zebra salaries", secret, doc(p("zebra numbers")));
    await mkPage(
      "Vacation",
      handbook,
      doc(
        p("Ask thirty days ahead: zebra"),
        mention(page["Zebra salaries"], "Zebra salaries"),
      ),
    );
    await mkPage("Vacation draft", handbook, doc(p("zebra draft")), {
      status: "DRAFT",
      parentId: page.Vacation,
    });
    await mkPage(
      "Long",
      handbook,
      doc(
        ...Array.from({ length: 900 }, (_, i) =>
          p(`Line ${i} ${"x".repeat(60)}`),
        ),
      ),
    );
    asAdmin = await agentFor(admin);
    asViewer = await agentFor(viewer);
    asLimited = await agentFor(admin, [handbook]);
    asOutsider = await agentFor(outsider);
  });

  afterAll(async () => {
    await Promise.all(
      [asAdmin, asViewer, asLimited, asOutsider].map((a) => a?.client.close()),
    );
    await prisma.instanceSettings.update({
      where: { id: 1 },
      data: { agentsAllowed: false },
    });
    await app.close();
  });

  it("offers exactly the read tools", async () => {
    expect((await asViewer.tools()).sort()).toEqual([
      "get_page",
      "get_space",
      "list_spaces",
      "search_pages",
    ]);
  });

  it("reads spaces, their tree and pages in Markdown", async () => {
    const spaces = JSON.parse((await asAdmin.call("list_spaces")).text);
    expect(spaces.map((s: { name: string }) => s.name)).toEqual([
      "Handbook",
      "Zebra payroll",
    ]);
    const space = (await asAdmin.call("get_space", { space_id: handbook }))
      .text;
    expect(space).toContain("About Handbook");
    expect(space).toContain(
      `- Vacation [${page.Vacation}]\n  - Vacation draft [${page["Vacation draft"]}] (draft)`,
    );
    const read = (await asAdmin.call("get_page", { page_id: page.Vacation }))
      .text;
    expect(read).toContain("Ask thirty days ahead");
    expect(read).toMatch(/revision: [0-9a-f]{16}/);
    expect(read).toContain("Zebra salaries"); // the admin reads the mentioned page
  });

  it("finds pages by phrase with an excerpt", async () => {
    const { results } = JSON.parse(
      (await asAdmin.call("search_pages", { query: "thirty days" })).text,
    );
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      id: page.Vacation,
      excerpt: expect.stringContaining("thirty days"),
    });
  });

  it("gives long pages in parts that join back", async () => {
    const parts: string[] = [];
    let offset = 0;
    for (;;) {
      const { text } = await asAdmin.call("get_page", {
        page_id: page.Long,
        offset,
      });
      const [head, body] = text.split("\n\n---\n\n");
      parts.push(body);
      const next = /next_offset: (\d+)/.exec(head);
      if (!next) break;
      offset = Number(next[1]);
    }
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.join("").match(/Line \d+ /g)).toHaveLength(900);
  });

  it("shows a reader nothing hidden: no restricted space, no draft, no title through a mention", async () => {
    const seen = [
      await asViewer.call("list_spaces"),
      await asViewer.call("get_space", { space_id: handbook }),
      await asViewer.call("search_pages", { query: "zebra" }),
      await asViewer.call("get_page", { page_id: page.Vacation }),
    ].map((r) => r.text);
    expect(seen.join()).not.toMatch(/Zebra (payroll|salaries)|Vacation draft/);
    expect(seen[3]).toContain("page without access");
    for (const [tool, args] of [
      ["get_space", { space_id: secret }],
      ["get_page", { page_id: page["Zebra salaries"] }],
      ["get_page", { page_id: page["Vacation draft"] }],
    ] as const)
      expect(await asViewer.call(tool, args)).toMatchObject({
        isError: true,
        text: expect.stringContaining("not found"),
      });
  });

  it("keeps a connection inside its spaces, an ADMIN's too", async () => {
    const seen = [
      await asLimited.call("list_spaces"),
      await asLimited.call("get_space", { space_id: handbook }),
      await asLimited.call("search_pages", { query: "zebra" }),
      await asLimited.call("search_pages", {
        query: "zebra",
        space_id: secret,
      }),
      await asLimited.call("get_page", { page_id: page.Vacation }),
    ].map((r) => r.text);
    expect(seen.join()).not.toMatch(/Zebra (payroll|salaries)/);
    expect(
      await asLimited.call("get_space", { space_id: secret }),
    ).toMatchObject({ isError: true });
    expect(
      await asLimited.call("get_page", { page_id: page["Zebra salaries"] }),
    ).toMatchObject({ isError: true });
  });

  it("keeps organizations apart", async () => {
    expect((await asOutsider.call("list_spaces")).text).toBe("[]");
    expect(
      JSON.parse(
        (await asOutsider.call("search_pages", { query: "zebra" })).text,
      ).results,
    ).toEqual([]);
    expect(
      await asOutsider.call("get_space", { space_id: handbook }),
    ).toMatchObject({ isError: true });
    expect(
      await asOutsider.call("get_page", { page_id: page.Vacation }),
    ).toMatchObject({ isError: true });
  });

  it("reads a whiteboard as its text", async () => {
    await mkPage(
      "Board",
      handbook,
      {},
      { kind: "WHITEBOARD", searchText: "box one" },
    );
    const read = (await asAdmin.call("get_page", { page_id: page.Board })).text;
    expect(read).toContain("box one");
    expect(read).toContain("you_can_edit: false");
  });

  it("answers an unknown or malformed argument with an error the model can read", async () => {
    expect(await asAdmin.call("get_page", { page_id: "nope" })).toMatchObject({
      isError: true,
      text: expect.stringContaining("page_id"),
    });
    expect(
      await asAdmin.call("get_page", { page_id: page.Vacation, pageId: "x" }),
    ).toMatchObject({ isError: true, text: expect.stringContaining("pageId") });
  });
});
