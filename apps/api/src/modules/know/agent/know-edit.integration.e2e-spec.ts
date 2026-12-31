import {
  appendParagraph,
  doc,
  startHarness,
  texts,
  until,
  type Harness,
} from "../../collab/collab-integration-harness";
import {
  connectAgent,
  createToken,
  enableAgents,
  type TestAgent,
} from "../../agents/agent-harness";
import type { TestActor } from "../../../test-helpers";

const p = (text: string) => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});
const h2 = (text: string) => ({
  type: "heading",
  attrs: { level: 2 },
  content: [{ type: "text", text }],
});
type Block = { type: string; content?: { text?: string }[] };
const blocks = (content: unknown) => (content as { content: Block[] }).content;

/** docs/specs/mcp/know-agents R-03, R-22 to R-24: an agent edits a page people have open. The real API, collab and MCP client. */
describe("KNOW agent edits integration e2e", () => {
  let h: Harness;
  let w: Awaited<ReturnType<Harness["world"]>>;
  let agent: TestAgent;
  let closed: TestAgent[] = [];

  const agentFor = async (who: TestActor, canWrite = true) => {
    const connected = await connectAgent(
      h.app,
      (await createToken(h.app, who, { canWrite })).token,
    );
    closed.push(connected);
    return connected;
  };
  const revisionOf = async (tool: string, args: object) => {
    const { text } = await agent.call(tool, { ...args });
    return /revision: (\w+)/.exec(text)![1];
  };
  const read = (page_id: string) => revisionOf("get_page", { page_id });
  const save = async (
    args: Record<string, unknown>,
    as = agent,
    tool = "save_page",
  ) => {
    const { text, isError } = await as.call(tool, args);
    return isError
      ? { error: text, revision: "" }
      : { error: null, ...(JSON.parse(text) as { revision: string }) };
  };
  const copies = (pageId: string) =>
    h.prisma.pageVersion.findMany({
      where: { pageId },
      orderBy: { version: "asc" },
    });
  /** A page with an uploaded image and an embed between two sections. */
  const richPage = async () => {
    const id = await w.mkPage();
    const content = {
      type: "doc",
      content: [
        p("Intro"),
        {
          type: "image",
          attrs: {
            src: `organizations/${w.admin.orgId}/pages/${id}/a.png`,
            alt: null,
          },
        },
        h2("Days"),
        p("Two days"),
        h2("Video"),
        {
          type: "embed",
          attrs: {
            provider: "youtube",
            url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
          },
        },
      ],
    };
    await h.prisma.page.update({ where: { id }, data: { content } });
    return id;
  };

  beforeAll(async () => {
    h = await startHarness();
    w = await h.world();
    await enableAgents(h.prisma, w.admin.orgId);
    await h.prisma.userCapability.createMany({
      data: [w.editor, w.viewer].flatMap((who) =>
        (["KNOW_AGENT_CONNECT", "KNOW_SPACE_CREATE"] as const).map(
          (capability) => ({
            userId: who.id,
            organizationId: w.admin.orgId,
            capability,
            grantedById: w.admin.id,
          }),
        ),
      ),
    });
    agent = await agentFor(w.editor);
  });

  afterEach(() => h.disconnectAll());

  afterAll(async () => {
    await Promise.all(closed.map((a) => a.client.close()));
    closed = [];
    await h.prisma.instanceSettings.update({
      where: { id: 1 },
      data: { agentsAllowed: false },
    });
    await h.stop();
  });

  it("replaces a section of a page never opened and keeps every other block, image and embed included", async () => {
    const id = await richPage();
    // As the editor stores it, with the defaults written.
    const { revision } = await save({
      page_id: id,
      revision: await read(id),
      title: "Rich",
    });
    const before = await h.row(id);
    const saved = await save({
      page_id: id,
      revision,
      replace_section: { heading: ["Days"], markdown: "**Three** days" },
    });
    expect(saved.error).toBeNull();
    const after = await h.row(id);
    expect(after.title).toBe("Rich");
    expect(after.lastEditedById).toBe(w.editor.id);
    const [a, b] = [blocks(before.content), blocks(after.content)];
    expect(b).toHaveLength(6);
    for (const i of [0, 1, 2, 4, 5]) expect(b[i]).toEqual(a[i]);
    expect(after.searchText).toContain("Three days");
    // What it answered is what is there, so the next edit needs no reading.
    expect(saved.revision).toBe(await read(id));
    expect(
      await h.prisma.auditLog.findFirst({
        where: { entityId: id },
        orderBy: { createdAt: "desc" },
      }),
    ).toMatchObject({
      action: "Page.UPDATE",
      actorId: w.editor.id,
      agentName: "Test agent",
      newValues: { edit: ["replace_section"] },
    });
  });

  it("refuses to rewrite a block Markdown cannot hold, naming it", async () => {
    const id = await richPage();
    const { error } = await save({
      page_id: id,
      revision: await read(id),
      replace_section: { heading: ["Video"], markdown: "x" },
    });
    expect(error).toContain("embed");
    expect(await copies(id)).toHaveLength(0);
  });

  it("shows the edit at once to whoever has the page open, next to what they type", async () => {
    const id = await w.mkPage({ text: "start" });
    const person = h.connect(w.admin.token, id);
    await h.synced(person);
    appendParagraph(person.ydoc, "typed by a person");
    await until(
      async () =>
        (await agent.call("get_page", { page_id: id })).text.includes(
          "typed by a person",
        ),
      "the agent to read what was just typed",
    );
    const saved = await save({
      page_id: id,
      revision: await read(id),
      edits: [{ find: "start", replace: "started" }],
    });
    expect(saved.error).toBeNull();
    await until(
      () => texts(person.ydoc).join("|") === "started|typed by a person",
      "the edit to arrive",
    );
  });

  it("refuses an old revision and changes nothing", async () => {
    const id = await w.mkPage({ text: "start" });
    const old = await read(id);
    const person = h.connect(w.admin.token, id);
    await h.synced(person);
    appendParagraph(person.ydoc, "from a person");
    await until(async () => (await read(id)) !== old, "the change to be read");
    const { error } = await save({
      page_id: id,
      revision: old,
      append: "from the agent",
    });
    expect(error).toContain("CONTENT_CHANGED");
    expect(texts(person.ydoc)).toEqual(["start", "from a person"]);
    expect((await save({ page_id: id, append: "x" })).error).toContain(
      "revision",
    );
  });

  it("does not write over a change that arrives between the check and the write", async () => {
    const id = await w.mkPage({ text: "start" });
    const person = h.connect(w.admin.token, id);
    await h.synced(person);
    const revision = await read(id);
    const { CollabClient } = await import("../../collab/collab.client");
    const collab = h.app.get(CollabClient);
    const real = collab.replace.bind(collab);
    const spy = jest
      .spyOn(collab, "replace")
      .mockImplementationOnce(async (...args) => {
        const other = h.connect(w.admin.token, id);
        await h.synced(other);
        appendParagraph(other.ydoc, "just in time");
        await until(
          () => texts(person.ydoc).includes("just in time"),
          "the change to reach collab",
        );
        return real(...args);
      });
    const { error } = await save({ page_id: id, revision, append: "late" });
    spy.mockRestore();
    expect(error).toContain("CONTENT_CHANGED");
    expect(texts(person.ydoc)).toEqual(["start", "just in time"]);
  });

  it("keeps one copy per streak of edits, and another after a person edits", async () => {
    const id = await w.mkPage({ text: "original" });
    let { revision } = await save({
      page_id: id,
      revision: await read(id),
      append: "one",
    });
    ({ revision } = await save({ page_id: id, revision, append: "two" }));
    const first = await copies(id);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ label: null, authorId: w.editor.id });
    expect(linesOf(first[0].content)).toEqual(["original"]);

    const person = h.connect(w.admin.token, id);
    await h.synced(person);
    appendParagraph(person.ydoc, "by a person");
    await until(async () => (await read(id)) !== revision, "the save");
    await save({ page_id: id, revision: await read(id), append: "three" });
    const second = await copies(id);
    expect(second).toHaveLength(2);
    expect(linesOf(second[1].content)).toEqual([
      "original",
      "one",
      "two",
      "by a person",
    ]);
  });

  it("needs no copy to keep writing the draft it just created", async () => {
    const created = await save({ space_id: w.space.id, title: "New" });
    const { id } = created as unknown as { id: string };
    const { error } = await save({
      page_id: id,
      revision: created.revision,
      append: "First words",
    });
    expect(error).toBeNull();
    expect(await copies(id)).toHaveLength(0);
    const row = await h.row(id);
    expect(row.status).toBe("DRAFT");
    expect(linesOf(row.content)).toEqual(["First words"]);
  });

  it("edits a published page and leaves it published; a whiteboard is refused", async () => {
    const id = await w.mkPage({ text: "public" });
    await save({ page_id: id, revision: await read(id), append: "more" });
    expect((await h.row(id)).status).toBe("PUBLISHED");
    const board = await h.prisma.page.create({
      data: {
        spaceId: w.space.id,
        title: "Board",
        kind: "WHITEBOARD",
        status: "PUBLISHED",
        icon: "shapes",
        authorId: w.admin.id,
      },
    });
    expect(
      (await save({ page_id: board.id, revision: "x", append: "y" })).error,
    ).toContain("whiteboard");
  });

  it("refuses a person who only reads and one of another organization", async () => {
    const id = await w.mkPage({ text: "mine" });
    const revision = await read(id);
    const viewer = await agentFor(w.viewer);
    expect(
      (await save({ page_id: id, revision, append: "x" }, viewer)).error,
    ).toContain("permission");
    const elsewhere = await h.world();
    await enableAgents(h.prisma, elsewhere.admin.orgId);
    const outsider = await agentFor(elsewhere.admin);
    expect(
      (await save({ page_id: id, revision, append: "x" }, outsider)).error,
    ).toContain("not found");
    expect(
      (
        await save(
          { space_id: w.space.id, revision, name: "x" },
          outsider,
          "save_space",
        )
      ).error,
    ).toContain("not found");
    expect((await h.row(id)).content).toEqual(doc("mine"));
  });

  it("edits a space's description live and its name; an EDITOR cannot", async () => {
    const id = w.space.id;
    await h.prisma.space.update({
      where: { id },
      data: { descriptionContent: doc("About us") },
    });
    const manager = await agentFor(w.admin);
    const person = h.connect(w.admin.token, id, "know.space");
    await h.synced(person);
    const revision = await revisionOf("get_space", { space_id: id });
    const args = {
      space_id: id,
      revision,
      name: "Renamed",
      append: "And more",
    };
    expect((await save(args, agent, "save_space")).error).toContain(
      "permission",
    );
    const saved = await save(args, manager, "save_space");
    expect(saved.error).toBeNull();
    await until(
      () => texts(person.ydoc).includes("And more"),
      "the description to arrive",
    );
    const row = await h.prisma.space.findUniqueOrThrow({ where: { id } });
    expect(row.name).toBe("Renamed");
    expect(linesOf(row.descriptionContent)).toEqual(["About us", "And more"]);
    expect(
      (saved as unknown as { description_revision: string })
        .description_revision,
    ).toBe(await revisionOf("get_space", { space_id: id }));
    expect((await save(args, manager, "save_space")).error).toContain(
      "CONTENT_CHANGED",
    );
    expect(
      await h.prisma.auditLog.findFirst({
        where: {
          entityId: id,
          agentName: { not: null },
          oldValues: { path: ["descriptionContent", "type"], equals: "doc" },
        },
      }),
    ).not.toBeNull();
  });

  it("saves nothing while collab is down", async () => {
    const id = await w.mkPage({ text: "safe" });
    const revision = await read(id);
    const url = process.env.COLLAB_URL;
    process.env.COLLAB_URL = "http://127.0.0.1:9";
    const { error } = await save({ page_id: id, revision, append: "x" });
    process.env.COLLAB_URL = url;
    expect(error).toContain("COLLAB_UNAVAILABLE");
    expect((await h.row(id)).content).toEqual(doc("safe"));
  });
});

const linesOf = (content: unknown) =>
  blocks(content).map((b) => b.content?.map((n) => n.text).join("") ?? "");
