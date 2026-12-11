import type { DocumentListItem } from "@/lib/documents/types"
import type { PageTreeNode } from "@/lib/know-api"
import { compareNames } from "@/lib/tree-gap"

/** "manual" is the tree's order for pages (files by name): the one where rows can be reordered. */
export type ContentSort = "manual" | "name" | "updated"

export type ContentRow =
  | {
      kind: "page"
      id: string
      name: string
      updatedAt: string
      page: PageTreeNode
    }
  | {
      kind: "file"
      id: string
      name: string
      updatedAt: string
      doc: DocumentListItem
    }

/**
 * What a page (or the space root) holds: its child pages, then its files, like folders before
 * files in a file explorer. Both groups follow the chosen order ("manual": pages as given, which
 * is the tree's order, files by name); `untitled` names a page with no title so it sorts as it reads.
 */
export function contentRows(
  pages: PageTreeNode[],
  files: DocumentListItem[],
  sort: ContentSort,
  order: "asc" | "desc",
  untitled: (title: string) => string
): ContentRow[] {
  const byName = (a: ContentRow, b: ContentRow) => compareNames(a.name, b.name)
  const compare = (a: ContentRow, b: ContentRow) => {
    const result =
      sort === "name"
        ? byName(a, b)
        : +new Date(a.updatedAt) - +new Date(b.updatedAt) || byName(a, b)
    return order === "asc" ? result : -result
  }
  const pageRows: ContentRow[] = pages.map((page) => ({
    kind: "page",
    id: page.id,
    name: untitled(page.title),
    updatedAt: page.updatedAt,
    page,
  }))
  const fileRows: ContentRow[] = files.map((doc) => ({
    kind: "file",
    id: doc.id,
    name: doc.name,
    updatedAt: doc.updatedAt,
    doc,
  }))
  if (sort === "manual") return [...pageRows, ...fileRows.sort(byName)]
  return [...pageRows.sort(compare), ...fileRows.sort(compare)]
}

/** The files a page or the space root owns, from every file of the space. */
export function filesOf(
  files: DocumentListItem[],
  owner: { kind: "page" | "space"; id: string }
): DocumentListItem[] {
  return files.filter((f) =>
    owner.kind === "page" ? f.pageId === owner.id : f.pageId === null
  )
}
