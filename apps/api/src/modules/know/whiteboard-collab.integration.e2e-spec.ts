import * as Y from "yjs";
import {
  Client,
  Harness,
  pause,
  startHarness,
  until,
} from "../collab/collab-integration-harness";

const rect = (id: string, index: string, version = 1) => ({
  id,
  type: "rectangle",
  version,
  versionNonce: version,
  isDeleted: false,
  index,
});
const elementIds = (ydoc: Y.Doc) => [...ydoc.getMap("elements").keys()].sort();

/** Whiteboards edited live: the real API, the real collab service and real Hocuspocus clients. */
describe("KNOW whiteboard collab integration e2e", () => {
  let h: Harness;

  beforeAll(async () => {
    h = await startHarness();
  });

  afterEach(() => h.disconnectAll());

  afterAll(() => h?.stop());

  /** A WHITEBOARD page in the world's restricted space: ADMIN and EDITOR write, VIEWER reads. */
  const setup = async () => {
    const w = await h.world();
    const page = (
      await h.http
        .post(`/api/v1/know/spaces/${w.space.id}/pages`)
        .set(w.admin.auth)
        .send({ title: "Live board", kind: "WHITEBOARD" })
        .expect(201)
    ).body.data as { id: string; whiteboardId: string };
    const board = () =>
      h.prisma.whiteboard.findUniqueOrThrow({
        where: { id: page.whiteboardId },
      });
    const open = (token: string): Client =>
      h.connect(token, page.whiteboardId, "know.whiteboard");
    return { ...w, page, board, open };
  };

  it("merges two editors drawing at the same time and saves the scene", async () => {
    const { admin, editor, board, open } = await setup();
    const a = open(admin.token);
    const b = open(editor.token);
    await h.synced(a, b);

    a.ydoc.getMap("elements").set("from-a", rect("from-a", "a1"));
    b.ydoc.getMap("elements").set("from-b", rect("from-b", "a2"));
    await until(
      () =>
        elementIds(a.ydoc).length === 2 &&
        JSON.stringify(elementIds(a.ydoc)) ===
          JSON.stringify(elementIds(b.ydoc)),
      "both boards to converge",
    );

    // A later version of one element replaces it for everyone.
    b.ydoc.getMap("elements").set("from-a", rect("from-a", "a1", 2));
    await until(
      () =>
        (a.ydoc.getMap("elements").get("from-a") as { version: number })
          .version === 2,
      "the edit to arrive",
    );
    await until(async () => {
      const scene = (await board()).scene as {
        elements: { id: string; version: number }[];
      };
      return (
        scene.elements.length === 2 &&
        scene.elements.find((e) => e.id === "from-a")?.version === 2
      );
    }, "the save");
    const scene = (await board()).scene as { elements: { id: string }[] };
    expect(scene.elements.map((e) => e.id)).toEqual(["from-a", "from-b"]);
  });

  it("lets a viewer watch live without changing the board or sending a cursor", async () => {
    const { admin, viewer, board, open } = await setup();
    const writer = open(admin.token);
    const reader = open(viewer.token);
    await h.synced(writer, reader);

    reader.ydoc.getMap("elements").set("tampered", rect("tampered", "a0"));
    reader.provider.setAwarenessField("cursor", { x: 1, y: 1 });
    writer.provider.setAwarenessField("cursor", { x: 5, y: 5 });
    await pause(400);
    expect(elementIds(writer.ydoc)).toEqual([]);

    writer.ydoc.getMap("elements").set("legit", rect("legit", "a1"));
    await until(
      () => elementIds(reader.ydoc).includes("legit"),
      "the viewer to receive the edit",
    );
    await until(() => {
      const states = [...reader.provider.awareness!.getStates().values()];
      return states.some(
        (s) => (s.cursor as { x?: number } | undefined)?.x === 5,
      );
    }, "the writer's cursor to reach the viewer");
    const seenByWriter = [...writer.provider.awareness!.getStates().values()];
    expect(
      seenByWriter.some(
        (s) => (s.cursor as { x?: number } | undefined)?.x === 1,
      ),
    ).toBe(false);
    await until(
      async () =>
        ((await board()).scene as { elements: unknown[] }).elements.length ===
        1,
      "the save",
    );
    expect(JSON.stringify((await board()).scene)).not.toContain("tampered");
  });

  it("rejects a pasted dataURL and goes back to the saved scene", async () => {
    const { admin, editor, board, open } = await setup();
    const a = open(admin.token);
    const b = open(editor.token);
    await h.synced(a, b);
    a.ydoc.getMap("elements").set("ok", rect("ok", "a1"));
    await until(
      async () =>
        ((await board()).scene as { elements: unknown[] }).elements.length ===
        1,
      "the first save",
    );

    b.ydoc
      .getMap("files")
      .set("f", { id: "f", mimeType: "image/png", dataURL: "data:x" });
    await until(
      () => b.events.closes.includes("invalid-content"),
      "the author to be closed",
    );
    await until(
      () => a.ydoc.getMap("files").size === 0,
      "the live board to go back",
    );
    expect(JSON.stringify((await board()).scene)).not.toContain("dataURL");
  });

  it("closes the live board when its page is deleted", async () => {
    const { admin, editor, page, open } = await setup();
    const a = open(admin.token);
    const b = open(editor.token);
    await h.synced(a, b);
    await h.http
      .delete(`/api/v1/know/pages/${page.id}`)
      .set(admin.auth)
      .expect(200);
    await until(
      () => [a, b].every((c) => c.events.closes.includes("document-deleted")),
      "both sessions to close",
    );
  });
});
