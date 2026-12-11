import { getSchema } from "@tiptap/core"
import { Fragment } from "@tiptap/pm/model"
import { schemaExtensions } from "@cluster/editor-schema"
import { stripForeignWhiteboards, whiteboardIdsIn } from "./whiteboard-paste"

const schema = getSchema(schemaExtensions)
const board = (whiteboardId: string) =>
  schema.nodes.whiteboard.create({ whiteboardId })
const para = (text: string) =>
  schema.nodes.paragraph.create(null, schema.text(text))

describe("whiteboard paste guard", () => {
  it("keeps this page's boards and drops boards of other pages, at any depth", () => {
    const pasted = Fragment.fromArray([
      para("a"),
      board("mine"),
      board("theirs"),
      schema.nodes.blockquote.create(null, [para("q"), board("theirs")]),
    ])
    const out = stripForeignWhiteboards(pasted, new Set(["mine"]))
    const ids: string[] = []
    out.forEach((node) =>
      node.descendants((n) => {
        if (n.type.name === "whiteboard") ids.push(n.attrs.whiteboardId)
      })
    )
    out.forEach((node) => {
      if (node.type.name === "whiteboard") ids.push(node.attrs.whiteboardId)
    })
    expect(ids).toEqual(["mine"])
    expect(out.childCount).toBe(3)
  })

  it("collects the board ids of a document", () => {
    const doc = schema.nodes.doc.create(null, [
      para("x"),
      board("one"),
      schema.nodes.blockquote.create(null, [board("two")]),
    ])
    expect([...whiteboardIdsIn(doc)].sort()).toEqual(["one", "two"])
  })
})
