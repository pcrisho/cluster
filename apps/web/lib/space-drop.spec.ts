import type { DocumentListItem } from "@/lib/documents/types"
import type { PageTreeNode } from "@/lib/know-api"
import { buildTree } from "@/lib/page-tree"

import { resolveSpaceDrop } from "./space-drop"

const page = (id: string, parentId: string | null, order = 0) =>
  ({ id, parentId, order, title: id }) as PageTreeNode
// a ─ a1 ─ a11 ;  b
const pages = [
  page("a", null, 0),
  page("a1", "a"),
  page("a11", "a1"),
  page("b", null, 1),
]
const roots = buildTree(pages)
const all = { edit: true, manage: true }
const file = (pageId: string | null) =>
  ({ id: "f", name: "f.pdf", pageId }) as DocumentListItem
const resolve = (
  item: Parameters<typeof resolveSpaceDrop>[2],
  pageId: string | null,
  can = all
) => resolveSpaceDrop(pages, roots, item, pageId, can)

describe("resolveSpaceDrop", () => {
  it("moves a file into another page or the root, and does nothing where it already is", () => {
    expect(resolve({ kind: "file", doc: file("a") }, "b")).toMatchObject({
      kind: "move",
      plan: { kind: "file", pageId: "b" },
    })
    expect(resolve({ kind: "file", doc: file("a") }, null)).toMatchObject({
      kind: "move",
      plan: { kind: "file", pageId: null },
    })
    expect(resolve({ kind: "file", doc: file("a") }, "a")).toBeNull()
  })

  it("refuses the root to a file for someone who does not manage the space", () => {
    expect(
      resolve({ kind: "file", doc: file("a") }, null, {
        edit: true,
        manage: false,
      })
    ).toEqual({ kind: "refused", reason: "rootManagersOnly" })
  })

  it("refuses a page inside its own subpages and ignores the page itself", () => {
    for (const inside of ["a1", "a11"])
      expect(resolve({ kind: "page", id: "a" }, inside)).toEqual({
        kind: "refused",
        reason: "insideItself",
      })
    expect(resolve({ kind: "page", id: "a" }, "a")).toBeNull()
  })

  it("puts a page last inside another, or last at the root", () => {
    expect(resolve({ kind: "page", id: "b" }, "a1")).toEqual({
      kind: "move",
      plan: { kind: "page", id: "b", target: { parentId: "a1", index: 1 } },
    })
    expect(resolve({ kind: "page", id: "a1" }, null)).toEqual({
      kind: "move",
      plan: { kind: "page", id: "a1", target: { parentId: null, index: 2 } },
    })
    expect(resolve({ kind: "page", id: "b" }, null)).toBeNull()
  })

  it("does nothing for someone who cannot edit", () => {
    expect(
      resolve({ kind: "page", id: "b" }, "a", { edit: false, manage: false })
    ).toBeNull()
  })
})
