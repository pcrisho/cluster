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

/** docs/specs/mcp/know-agents R-18 to R-20, R-25 to R-27: creating, moving and naming versions, and who cannot. Edits are in know-edit.integration. */
describe("KNOW agent write tools e2e", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let admin: TestActor;
  let editor: TestActor;
  let viewer: TestActor;
  let handbook: string;
  let other: string;
  const agents: Record<
    "admin" | "editor" | "viewer" | "readOnly" | "limited" | "outsider",
    TestAgent
  > = {} as never;

  const mkSpace = async (name: string) =>
    (
      await prisma.space.create({
        data: {
          name,
          restricted: false,
          organizationId: admin.orgId,
          createdBy: admin.id,
        },
      })
    ).id;
  const mkPage = async (title: string, over: object = {}) =>
    (
      await prisma.page.create({
        data: {
          spaceId: handbook,
          title,
          status: "PUBLISHED",
          icon: "file-text",
          authorId: admin.id,
          ...over,
        },
      })
    ).id;
  const agentFor = async (
    who: TestActor,
    grant: { canWrite?: boolean; spaceIds?: string[] | null } = {},
  ) =>
    connectAgent(
      app,
      (await createToken(app, who, { canWrite: true, ...grant })).token,
    );
  const ok = async (
    agent: TestAgent,
    tool: string,
    args: Record<string, unknown>,
  ) => {
    const { text, isError } = await agent.call(tool, args);
    if (isError) throw new Error(text);
    return JSON.parse(text) as Record<string, string>;
  };
  const refused = async (
    agent: TestAgent,
    tool: string,
    args: Record<string, unknown>,
  ) => {
    const { text, isError } = await agent.call(tool, args);
    expect({ text, isError }).toMatchObject({ isError: true });
    return text;
  };
  const page = (id: string) => prisma.page.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(SystemPrismaService);
    admin = await createActor(app, "kw-admin", "ADMIN");
    editor = await createActor(app, "kw-editor", "COLLABORATOR", admin.orgId);
    viewer = await createActor(app, "kw-viewer", "COLLABORATOR", admin.orgId);
    const outsider = await createActor(app, "kw-outsider", "ADMIN");
    await enableAgents(prisma, admin.orgId, outsider.orgId);
    handbook = await mkSpace("Handbook");
    other = await mkSpace("Other");
    const capable = (who: TestActor, capability: string) => ({
      userId: who.id,
      organizationId: admin.orgId,
      capability: capability as never,
      grantedById: admin.id,
    });
    await prisma.userCapability.createMany({
      data: [
        capable(editor, "KNOW_AGENT_CONNECT"),
        capable(viewer, "KNOW_AGENT_CONNECT"),
        // Lets the viewer hold a connection that writes: what stops it must be the space.
        capable(viewer, "KNOW_SPACE_CREATE"),
      ],
    });
    await prisma.spaceAccess.create({
      data: {
        spaceId: handbook,
        userId: editor.id,
        role: "EDITOR",
        createdById: admin.id,
      },
    });
    agents.admin = await agentFor(admin);
    agents.editor = await agentFor(editor);
    agents.viewer = await agentFor(viewer);
    agents.readOnly = await agentFor(admin, { canWrite: false });
    agents.limited = await agentFor(admin, { spaceIds: [handbook] });
    agents.outsider = await agentFor(outsider);
  });

  afterAll(async () => {
    await Promise.all(Object.values(agents).map((a) => a?.client.close()));
    await prisma.instanceSettings.update({
      where: { id: 1 },
      data: { agentsAllowed: false },
    });
    await app.close();
  });

  it("offers the write tools only to a connection that writes, and none that publishes or deletes", async () => {
    const read = ["get_page", "get_space", "list_spaces", "search_pages"];
    expect((await agents.readOnly.tools()).sort()).toEqual(read);
    expect((await agents.editor.tools()).sort()).toEqual(
      [...read, "move_page", "save_page", "save_space", "save_version"].sort(),
    );
    const denied = await agents.readOnly
      .call("save_page", { space_id: handbook, title: "x" })
      .catch((error: Error) => ({ text: error.message, isError: true }));
    expect(denied.isError).toBe(true);
    expect(
      await prisma.page.count({ where: { spaceId: handbook, title: "x" } }),
    ).toBe(0);
  });

  describe("save_page to create", () => {
    it("creates a draft with its Markdown, under the parent, and records the agent", async () => {
      const parent = await mkPage("Parent");
      const saved = await ok(agents.editor, "save_page", {
        space_id: handbook,
        parent_id: parent,
        title: "Holidays",
        markdown:
          "# Holidays\n\nThirty days.\n\n![x](http://a.com/a.png)\n\n- a\n- b",
      });
      expect(saved).toMatchObject({
        title: "Holidays",
        status: "DRAFT",
        left_out: ["images that are not https links"],
      });
      expect(saved.next).toContain("review and publish");
      const row = await page(saved.id);
      expect(row).toMatchObject({
        status: "DRAFT",
        publishedAt: null,
        parentId: parent,
        spaceId: handbook,
        authorId: editor.id,
      });
      expect(row.searchText).toContain("Thirty days");
      expect(row.searchText).not.toContain("Holidays");
      expect(
        await prisma.auditLog.findFirst({ where: { entityId: saved.id } }),
      ).toMatchObject({
        action: "Page.CREATE",
        actorId: editor.id,
        agentName: "Test agent",
      });
      const read = await agents.editor.call("get_page", { page_id: saved.id });
      expect(read.text).toContain(`revision: ${saved.revision}`);
    });

    it("takes the title from the first heading, or keeps that heading when the title is another", async () => {
      const fromHeading = await ok(agents.editor, "save_page", {
        space_id: handbook,
        markdown: "# From heading\n\nText",
      });
      expect(fromHeading.title).toBe("From heading");
      const both = await ok(agents.editor, "save_page", {
        space_id: handbook,
        title: "Mine",
        markdown: "# Section\n\nText",
      });
      expect(both.title).toBe("Mine");
      expect((await page(both.id)).searchText).toContain("Section");
    });

    it("refuses what is missing, mixed or not Markdown, saving nothing", async () => {
      const before = await prisma.page.count({ where: { spaceId: handbook } });
      const base = { space_id: handbook, title: "Bad" };
      expect(
        await refused(agents.editor, "save_page", { title: "Bad" }),
      ).toContain("space_id");
      expect(
        await refused(agents.editor, "save_page", { space_id: handbook }),
      ).toContain("title");
      expect(
        await refused(agents.editor, "save_page", { ...base, append: "x" }),
      ).toContain("append");
      expect(
        await refused(agents.editor, "save_page", {
          ...base,
          markdown: "<b>x</b>",
        }),
      ).toContain("HTML");
      await refused(agents.editor, "save_page", {
        ...base,
        status: "PUBLISHED",
      });
      await refused(agents.editor, "save_page", {
        ...base,
        title: "two\nlines",
      });
      expect(await prisma.page.count({ where: { spaceId: handbook } })).toBe(
        before,
      );
    });

    it("answers a person without the right role, another organization and a space out of reach", async () => {
      const args = { space_id: handbook, title: "Nope" };
      expect(await refused(agents.viewer, "save_page", args)).toContain(
        "permission",
      );
      expect(await refused(agents.outsider, "save_page", args)).toContain(
        "not found",
      );
      expect(
        await refused(agents.limited, "save_page", {
          ...args,
          space_id: other,
        }),
      ).toContain("not found");
      expect(await prisma.page.count({ where: { title: "Nope" } })).toBe(0);
      await ok(agents.limited, "save_page", { ...args, title: "Reached" });
    });
  });

  describe("save_space to create", () => {
    it("creates it private, managed by the person, with its description", async () => {
      const saved = await ok(agents.viewer, "save_space", {
        name: "Onboarding",
        markdown: "Welcome **all**",
      });
      const space = await prisma.space.findUniqueOrThrow({
        where: { id: saved.id },
        include: { access: true },
      });
      expect(space).toMatchObject({
        restricted: true,
        createdBy: viewer.id,
        access: [{ userId: viewer.id, role: "MANAGER" }],
      });
      expect(JSON.stringify(space.descriptionContent)).toContain("Welcome");
      const read = await agents.viewer.call("get_space", {
        space_id: saved.id,
      });
      expect(read.text).toContain("Welcome **all**");
      expect(read.text).toContain(saved.description_revision);
      expect(
        (await agents.editor.call("get_space", { space_id: saved.id })).isError,
      ).toBe(true);
    });

    it("refuses a person without the capability and a connection limited to some spaces", async () => {
      const args = { name: "Never" };
      expect(await refused(agents.editor, "save_space", args)).toContain(
        "permission",
      );
      expect(await refused(agents.limited, "save_space", args)).toContain(
        "limited",
      );
      expect(await prisma.space.count({ where: args })).toBe(0);
    });
  });

  describe("move_page", () => {
    it("moves inside the space, to a position", async () => {
      const [target, first, moved] = [
        await mkPage("Target"),
        await mkPage("First"),
        await mkPage("Moved"),
      ];
      await ok(agents.editor, "move_page", {
        page_id: first,
        parent_id: target,
      });
      await ok(agents.editor, "move_page", {
        page_id: moved,
        parent_id: target,
        position: 0,
      });
      const children = await prisma.page.findMany({
        where: { parentId: target },
        orderBy: { order: "asc" },
      });
      expect(children.map((c) => c.id)).toEqual([moved, first]);
      await ok(agents.editor, "move_page", { page_id: moved, parent_id: null });
      expect((await page(moved)).parentId).toBeNull();
    });

    it("refuses to change who can see the page, in both directions", async () => {
      const closed = await mkPage("Closed", { restricted: true });
      const inside = await mkPage("Inside", { parentId: closed });
      const sibling = await mkPage("Sibling", { parentId: closed });
      const open = await mkPage("Open");
      expect(
        await refused(agents.admin, "move_page", {
          page_id: open,
          parent_id: closed,
        }),
      ).toContain("who can see");
      expect(
        await refused(agents.admin, "move_page", {
          page_id: inside,
          parent_id: null,
        }),
      ).toContain("who can see");
      expect(
        await refused(agents.admin, "move_page", {
          page_id: inside,
          parent_id: open,
        }),
      ).toContain("who can see");
      expect((await page(inside)).parentId).toBe(closed);
      // Under the same restriction nothing changes.
      await ok(agents.admin, "move_page", {
        page_id: inside,
        parent_id: sibling,
      });
      // To someone without access, the restricted parent does not exist.
      expect(
        await refused(agents.editor, "move_page", {
          page_id: open,
          parent_id: closed,
        }),
      ).toContain("not found");
    });

    it("refuses another space, a person who only reads, another organization and a space out of reach", async () => {
      const mine = await mkPage("Mine");
      const elsewhere = await mkPage("Elsewhere", { spaceId: other });
      const args = { page_id: mine, parent_id: null };
      await refused(agents.admin, "move_page", {
        page_id: mine,
        parent_id: elsewhere,
      });
      expect(await refused(agents.viewer, "move_page", args)).toContain(
        "permission",
      );
      expect(await refused(agents.outsider, "move_page", args)).toContain(
        "not found",
      );
      expect(
        await refused(agents.limited, "move_page", {
          page_id: elsewhere,
          parent_id: null,
        }),
      ).toContain("not found");
      expect((await page(mine)).parentId).toBeNull();
    });
  });

  describe("save_version", () => {
    it("names the page as it is, once per name", async () => {
      const id = await mkPage("Versioned");
      await ok(agents.editor, "save_version", {
        page_id: id,
        label: " v1.0.0 ",
      });
      expect(
        await refused(agents.editor, "save_version", {
          page_id: id,
          label: "v1.0.0",
        }),
      ).toContain("VERSION_LABEL_TAKEN");
      expect(
        await prisma.pageVersion.findMany({ where: { pageId: id } }),
      ).toMatchObject([{ label: "v1.0.0", authorId: editor.id }]);
    });

    it("refuses a person who only reads, another organization and a space out of reach", async () => {
      const id = await mkPage("Unversioned", { spaceId: other });
      const args = { page_id: id, label: "v1" };
      expect(await refused(agents.viewer, "save_version", args)).toContain(
        "permission",
      );
      expect(await refused(agents.outsider, "save_version", args)).toContain(
        "not found",
      );
      expect(await refused(agents.limited, "save_version", args)).toContain(
        "not found",
      );
      expect(await prisma.pageVersion.count({ where: { pageId: id } })).toBe(0);
    });
  });
});
