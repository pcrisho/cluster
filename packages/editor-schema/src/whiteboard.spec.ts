import {
  EMPTY_WHITEBOARD_SCENE,
  InvalidWhiteboardError,
  MAX_WHITEBOARD_ELEMENTS,
  assertValidWhiteboardScene,
  collectWhiteboardIds,
  extractWhiteboardText,
} from "./whiteboard";

const el = (id: string, extra: object = {}) => ({
  id,
  type: "rectangle",
  version: 1,
  versionNonce: 1,
  isDeleted: false,
  ...extra,
});
const scene = (elements: object[], files: object = {}) => ({
  schemaVersion: 1,
  elements,
  files,
});

describe("assertValidWhiteboardScene", () => {
  it("accepts the empty scene and a scene with elements and file metadata", () => {
    expect(() =>
      assertValidWhiteboardScene(EMPTY_WHITEBOARD_SCENE),
    ).not.toThrow();
    expect(() =>
      assertValidWhiteboardScene(
        scene([el("a"), el("b", { type: "image", fileId: "f1" })], {
          f1: { id: "f1", mimeType: "image/png", created: 1 },
        }),
      ),
    ).not.toThrow();
  });

  it("rejects an unknown schema version or a non-object", () => {
    expect(() => assertValidWhiteboardScene(null)).toThrow(
      InvalidWhiteboardError,
    );
    expect(() =>
      assertValidWhiteboardScene({
        ...EMPTY_WHITEBOARD_SCENE,
        schemaVersion: 2,
      }),
    ).toThrow(/schemaVersion/);
  });

  it("rejects embedded dataURLs anywhere in the scene", () => {
    expect(() =>
      assertValidWhiteboardScene(
        scene([], {
          f1: {
            id: "f1",
            mimeType: "image/png",
            dataURL: "data:image/png;base64,AAAA",
          },
        }),
      ),
    ).toThrow(/dataURL/);
    expect(() =>
      assertValidWhiteboardScene(
        scene([el("a", { customData: { dataURL: "data:x" } })]),
      ),
    ).toThrow(/dataURL/);
  });

  it("rejects more elements than the limit", () => {
    const many = Array.from({ length: MAX_WHITEBOARD_ELEMENTS + 1 }, (_, i) =>
      el(`e${i}`),
    );
    expect(() => assertValidWhiteboardScene(scene(many))).toThrow(/elements/);
  });

  it("rejects malformed elements and duplicate ids", () => {
    expect(() => assertValidWhiteboardScene(scene([{ type: "x" }]))).toThrow(
      /id/,
    );
    expect(() =>
      assertValidWhiteboardScene(scene([el("a", { version: "1" })])),
    ).toThrow(/version/);
    expect(() => assertValidWhiteboardScene(scene([el("a"), el("a")]))).toThrow(
      /duplicate/,
    );
  });
});

describe("extractWhiteboardText", () => {
  it("joins the text of live text elements and skips deleted ones", () => {
    expect(
      extractWhiteboardText(
        scene([
          el("a", { type: "text", text: "Login flow" }),
          el("b", { type: "text", text: "gone", isDeleted: true }),
          el("c"),
          el("d", { type: "text", text: "  API\ngateway " }),
        ]),
      ),
    ).toBe("Login flow API gateway");
  });

  it("tolerates garbage", () => {
    expect(extractWhiteboardText(null)).toBe("");
    expect(extractWhiteboardText({ elements: "x" })).toBe("");
  });
});

describe("collectWhiteboardIds", () => {
  it("returns the ids of embedded whiteboards anywhere in a document", () => {
    const board = (whiteboardId: string) => ({
      type: "whiteboard",
      attrs: { whiteboardId },
    });
    expect([
      ...collectWhiteboardIds({
        type: "doc",
        content: [
          board("a"),
          { type: "callout", content: [board("b"), board("a")] },
          board(""),
        ],
      }),
    ]).toEqual(["a", "b"]);
    expect(collectWhiteboardIds(null).size).toBe(0);
  });
});
