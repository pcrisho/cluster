import type { DocumentListItem } from "@/lib/documents/types"
import type { PageTreeNode } from "@/lib/know-api"

import { contentRows, filesOf } from "./content-rows"

const page = (id: string, title: string, updatedAt: string) =>
  ({ id, title, updatedAt }) as PageTreeNode
const file = (
  id: string,
  name: string,
  updatedAt: string,
  pageId: string | null
) => ({ id, name, updatedAt, pageId }) as DocumentListItem
const untitled = (title: string) => title || "Untitled"

const pages = [
  page("p2", "Zeta", "2026-01-03"),
  page("p1", "", "2026-01-01"),
  page("p3", "alpha 10", "2026-01-02"),
]
const files = [
  file("f1", "b.pdf", "2026-01-05", "x"),
  file("f2", "A.pdf", "2026-01-04", "x"),
]

describe("contentRows", () => {
  it("puts pages before files, each by name, untitled pages by their shown name", () => {
    const rows = contentRows(pages, files, "name", "asc", untitled)
    expect(rows.map((r) => r.id)).toEqual(["p3", "p1", "p2", "f2", "f1"])
  })

  it("keeps pages first when ordering by date, newest first", () => {
    const rows = contentRows(pages, files, "updated", "desc", untitled)
    expect(rows.map((r) => r.id)).toEqual(["p2", "p3", "p1", "f1", "f2"])
  })
})

describe("contentRows in manual order", () => {
  it("keeps the pages as given (the tree's order) and the files by name", () => {
    const rows = contentRows(pages, files, "manual", "asc", untitled)
    expect(rows.map((r) => r.id)).toEqual(["p2", "p1", "p3", "f2", "f1"])
  })
})

describe("filesOf", () => {
  it("picks a page's files, or the space's own for the root", () => {
    const all = [file("a", "a", "", "p"), file("b", "b", "", null)]
    expect(filesOf(all, { kind: "page", id: "p" }).map((f) => f.id)).toEqual([
      "a",
    ])
    expect(filesOf(all, { kind: "space", id: "s" }).map((f) => f.id)).toEqual([
      "b",
    ])
  })
})
