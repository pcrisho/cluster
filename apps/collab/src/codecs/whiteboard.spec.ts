import * as Y from "yjs"
import { InvalidContentError } from "../convert"
import { codecFor } from "./index"
import {
  whiteboardFieldsToYdoc,
  whiteboardReplaceFields,
  whiteboardYdocToFields,
} from "./whiteboard"

const el = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "rectangle",
  version: 1,
  versionNonce: 1,
  isDeleted: false,
  index: "a0",
  ...extra,
})
const scene = (elements: object[], files: object = {}) => ({
  schemaVersion: 1,
  elements,
  files,
})
const sync = (a: Y.Doc, b: Y.Doc) => {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
}

describe("whiteboard codec", () => {
  it("round-trips elements ordered by fractional index, files and the title", () => {
    const fields = {
      body: scene([el("b", { index: "a2" }), el("a", { index: "a1" })], {
        f: { id: "f", mimeType: "image/png", created: 1 },
      }),
      title: "Architecture",
    }
    const out = whiteboardYdocToFields(whiteboardFieldsToYdoc(fields))
    expect(out.title).toBe("Architecture")
    expect(out.body).toEqual(
      scene([el("a", { index: "a1" }), el("b", { index: "a2" })], {
        f: { id: "f", mimeType: "image/png", created: 1 },
      })
    )
  })

  it("keeps elements in a Y.Map keyed by id, and stores only live ones", () => {
    const doc = whiteboardFieldsToYdoc({ body: scene([el("a")]), title: "" })
    const elements = doc.getMap("elements")
    expect(elements.get("a")).toMatchObject({ id: "a" })
    elements.set("gone", el("gone", { isDeleted: true, version: 3 }))
    const out = whiteboardYdocToFields(doc).body as { elements: { id: string }[] }
    expect(out.elements.map((e) => e.id)).toEqual(["a"])
  })

  it("merges concurrent edits of different elements from two documents", () => {
    const base = whiteboardFieldsToYdoc({ body: scene([el("a")]), title: "" })
    const one = new Y.Doc()
    const two = new Y.Doc()
    Y.applyUpdate(one, Y.encodeStateAsUpdate(base))
    Y.applyUpdate(two, Y.encodeStateAsUpdate(base))
    one.getMap("elements").set("b", el("b", { index: "a1" }))
    two.getMap("elements").set("c", el("c", { index: "a2" }))
    two.getMap("elements").set("a", el("a", { version: 2, x: 10 }))
    sync(one, two)
    for (const doc of [one, two]) {
      const out = whiteboardYdocToFields(doc).body as {
        elements: { id: string; version: number }[]
      }
      expect(out.elements.map((e) => [e.id, e.version])).toEqual([
        ["a", 2],
        ["b", 1],
        ["c", 1],
      ])
    }
  })

  it("rejects dataURLs and invalid scenes with InvalidContentError", () => {
    expect(() =>
      whiteboardFieldsToYdoc({
        body: scene([], { f: { id: "f", mimeType: "image/png", dataURL: "data:x" } }),
        title: "",
      })
    ).toThrow(InvalidContentError)
    const doc = whiteboardFieldsToYdoc({ body: scene([]), title: "" })
    doc
      .getMap("files")
      .set("f", { id: "f", mimeType: "image/png", dataURL: "data:x" })
    expect(() => whiteboardYdocToFields(doc)).toThrow(InvalidContentError)
    doc.getMap("files").delete("f")
    doc.getMap("elements").set("bad", { id: "bad" })
    expect(() => whiteboardYdocToFields(doc)).toThrow(InvalidContentError)
  })

  it("replaces a live document with saved fields, writing only differences", () => {
    const doc = whiteboardFieldsToYdoc({
      body: scene([el("a"), el("b")]),
      title: "Old",
    })
    doc.getMap("elements").set("evil", { id: "evil" })
    let writes = 0
    doc.getMap("elements").observe((event) => {
      writes += event.changes.keys.size
    })
    whiteboardReplaceFields(doc, {
      body: scene([el("a"), el("b", { version: 2 })]),
      title: "New",
    })
    // "evil" removed and "b" rewritten; "a" untouched.
    expect(writes).toBe(2)
    const out = whiteboardYdocToFields(doc)
    expect(out.title).toBe("New")
    expect((out.body as { elements: object[] }).elements).toEqual([
      el("a"),
      el("b", { version: 2 }),
    ])
  })

  it("is chosen by kind; pages and spaces keep the prose codec", () => {
    expect(codecFor("know.whiteboard").fieldsToYdoc).toBe(whiteboardFieldsToYdoc)
    expect(codecFor("know.page").fieldsToYdoc).not.toBe(whiteboardFieldsToYdoc)
    expect(codecFor("know.space").fieldsToYdoc).not.toBe(whiteboardFieldsToYdoc)
  })
})
