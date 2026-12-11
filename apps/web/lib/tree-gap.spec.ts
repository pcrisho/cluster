import type { DocumentListItem } from "@/lib/documents/types"
import type { PageTreeNode } from "@/lib/know-api"
import { buildTree } from "@/lib/page-tree"

import {
  compareNames,
  fileSlot,
  flattenTree,
  pageSlot,
  slotAt,
  withoutDragged,
} from "./tree-gap"

const page = (id: string, parentId: string | null) =>
  ({ id, parentId, title: id }) as PageTreeNode
const file = (id: string, pageId: string | null, name = id) =>
  ({ id, pageId, name }) as DocumentListItem

// a ─┬ a1
//    ├ a2
//    └ (files) fa1, fa2
// b
// (root files) r1
const pages = [
  page("a", null),
  page("a1", "a"),
  page("a2", "a"),
  page("b", null),
]
const roots = buildTree(pages)
const files = new Map([
  ["a", [file("fa1", "a", "alpha.pdf"), file("fa2", "a", "gamma.pdf")]],
  ["", [file("r1", null, "root.pdf")]],
])
const names = new Map(
  [...files.values()].flat().map((f) => [f.id, f.name] as const)
)
const open = () => true
const rows = flattenTree(roots, open, files)
const keys = (r: { key: string }[]) => r.map((x) => x.key)

describe("flattenTree", () => {
  it("draws pages, then their child pages, then their files; root files last", () => {
    expect(keys(rows)).toEqual([
      "page:a",
      "page:a1",
      "page:a2",
      "file:fa1",
      "file:fa2",
      "page:b",
      "file:r1",
    ])
    expect(rows.map((r) => r.depth)).toEqual([0, 1, 1, 1, 1, 0, 0])
  })

  it("hides what a closed page holds", () => {
    expect(keys(flattenTree(roots, (id) => id !== "a", files))).toEqual([
      "page:a",
      "page:b",
      "file:r1",
    ])
  })
})

describe("withoutDragged", () => {
  it("takes a page with everything under it, a file alone", () => {
    expect(keys(withoutDragged(rows, "page:a"))).toEqual(["page:b", "file:r1"])
    expect(keys(withoutDragged(rows, "file:fa1"))).not.toContain("file:fa1")
    expect(withoutDragged(rows, "file:fa1")).toHaveLength(rows.length - 1)
  })
})

describe("slotAt", () => {
  it("is the first row whose middle is below the pointer", () => {
    const boxes = [0, 30, 60].map((top) => ({ top, height: 30 }))
    expect(slotAt(boxes, 5)).toBe(0)
    expect(slotAt(boxes, 20)).toBe(1)
    expect(slotAt(boxes, 200)).toBe(3)
  })
})

describe("pageSlot", () => {
  const without = withoutDragged(rows, "page:b")

  it("nests one level below the row above at most, and keeps the level of the row below at least", () => {
    // Right after a1: depth 1 (sibling) or 2 (inside a1).
    expect(pageSlot(without, 2, 9, roots, "b")).toMatchObject({
      depth: 2,
      target: { parentId: "a1", index: 0 },
    })
    expect(pageSlot(without, 2, 1, roots, "b")).toMatchObject({
      depth: 1,
      target: { parentId: "a", index: 1 },
    })
    // Before a2 the level cannot go above a2's.
    expect(pageSlot(without, 2, 0, roots, "b").depth).toBe(1)
  })

  it("never lands between two files: it moves back before the page's files", () => {
    // Slot 4 sits between fa1 and fa2.
    const between = pageSlot(without, 4, 1, roots, "b")
    expect(between.slot).toBe(3)
    expect(between.target).toEqual({ parentId: "a", index: 2 })
  })

  it("after a page's files it can only be the page's sibling or shallower", () => {
    // Slot 5: after fa2, at the end (b is gone, r1 follows).
    expect(pageSlot(without, 5, 3, roots, "b")).toMatchObject({
      depth: 0,
      target: null, // b at the root after a is where it already is
    })
  })

  it("never lands after the root files", () => {
    const end = pageSlot(withoutDragged(rows, "page:a1"), 6, 0, roots, "a1")
    expect(end.slot).toBe(5)
    expect(end.target).toEqual({ parentId: null, index: 2 })
  })

  it("goes last into a closed page", () => {
    const closed = flattenTree(roots, (id) => id !== "a", files)
    // b dragged; rows: a, r1. Slot 1 right after the closed a, one level deeper.
    const res = pageSlot(withoutDragged(closed, "page:b"), 1, 1, roots, "b")
    expect(res.target).toEqual({ parentId: "a", index: 2 })
  })

  it("moving down among siblings counts without the page itself", () => {
    // a1 to after a2 (inside a): index 1 among [a2].
    const w = withoutDragged(rows, "page:a1")
    expect(pageSlot(w, 2, 1, roots, "a1").target).toEqual({
      parentId: "a",
      index: 1,
    })
    // Its own place: nothing to do.
    expect(pageSlot(w, 1, 1, roots, "a1").target).toBeNull()
  })
})

describe("fileSlot", () => {
  const nameOf = (id: string) => names.get(id) ?? ""
  it("opens at the file's place by name among the page's files", () => {
    expect(fileSlot(rows, "a", true, "beta.pdf", nameOf)).toBe(4)
    expect(fileSlot(rows, "a", true, "zeta.pdf", nameOf)).toBe(5)
    expect(fileSlot(rows, "b", true, "x.pdf", nameOf)).toBe(6)
    expect(fileSlot(rows, null, true, "a.pdf", nameOf)).toBe(6)
    expect(fileSlot(rows, null, true, "z.pdf", nameOf)).toBe(7)
  })

  it("has no gap in a closed page", () => {
    expect(fileSlot(rows, "a", false, "beta.pdf", nameOf)).toBeNull()
  })

  it("compares names the way people read them", () => {
    expect(compareNames("file 2", "file 10")).toBeLessThan(0)
    expect(compareNames("Alpha", "alpha")).toBe(0)
  })
})
