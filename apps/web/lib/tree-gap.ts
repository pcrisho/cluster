import type { DocumentListItem } from "@/lib/documents/types"
import type { MoveTarget, TreeNode } from "@/lib/page-tree"

/** One visible row of the page tree, in the order it is drawn. */
export interface FlatRow {
  /** `page:<id>` or `file:<id>`; unique across both. */
  key: string
  kind: "page" | "file"
  id: string
  depth: number
  /** The page above it: a page's parent, a file's owner; null at the root. */
  parentId: string | null
}

/** One comparator for file names everywhere (tree, Contents, the gap), so the gap never lies. */
export const compareNames = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })

/**
 * The rows as drawn: each page, then (when open) its child pages and its files; the space's own
 * files after the root pages. `filesByOwner` uses "" for the root.
 */
export function flattenTree(
  roots: TreeNode[],
  isOpen: (id: string) => boolean,
  filesByOwner: Map<string, DocumentListItem[]>
): FlatRow[] {
  const out: FlatRow[] = []
  const files = (owner: string, depth: number, parentId: string | null) => {
    for (const f of filesByOwner.get(owner) ?? [])
      out.push({ key: `file:${f.id}`, kind: "file", id: f.id, depth, parentId })
  }
  const walk = (nodes: TreeNode[], depth: number, parentId: string | null) => {
    for (const n of nodes) {
      out.push({ key: `page:${n.id}`, kind: "page", id: n.id, depth, parentId })
      if (!isOpen(n.id)) continue
      walk(n.children, depth + 1, n.id)
      files(n.id, depth + 1, n.id)
    }
  }
  walk(roots, 0, null)
  files("", 0, null)
  return out
}

/** `rows` without the dragged row: a page goes with every row under it (it travels folded). */
export function withoutDragged(rows: FlatRow[], key: string): FlatRow[] {
  const at = rows.findIndex((r) => r.key === key)
  if (at < 0) return rows
  let end = at + 1
  if (rows[at].kind === "page")
    while (end < rows.length && rows[end].depth > rows[at].depth) end++
  return [...rows.slice(0, at), ...rows.slice(end)]
}

/** The slot (0…rows.length) under `y`: before the first row whose middle is below it. */
export function slotAt(
  boxes: readonly { top: number; height: number }[],
  y: number
): number {
  let s = 0
  while (s < boxes.length && boxes[s].top + boxes[s].height / 2 < y) s++
  return s
}

export interface PageSlot {
  /** Where the gap opens in `rows`. */
  slot: number
  depth: number
  /** Where the API puts the page; null when it is where it already is. */
  target: MoveTarget | null
}

/**
 * Where a page dropped at `slot` (in `rows`, which must not hold the page or its subtree) lands,
 * with the level it asked for (`want`) clamped by its neighbours: never deeper than one below the
 * row above (and never inside a file's page after that page's files: pages come first), never
 * shallower than the row below. A slot between two files, or after the root files, moves back to
 * before those files. The index ignores the page itself, as `planDrop` does.
 */
export function pageSlot(
  rows: FlatRow[],
  slot: number,
  want: number,
  roots: TreeNode[],
  pageId: string
): PageSlot {
  let s = slot
  const bounds = (at: number) => {
    const prev = rows[at - 1]
    const next = rows[at]
    const max = !prev
      ? 0
      : prev.kind === "file"
        ? prev.depth - 1
        : prev.depth + 1
    return { min: next ? next.depth : 0, max }
  }
  let { min, max } = bounds(s)
  if (min > max) {
    // Back to the start of the file group just above: pages go before a page's files.
    const owner = rows[s - 1].parentId
    while (
      s > 0 &&
      rows[s - 1].kind === "file" &&
      rows[s - 1].parentId === owner
    )
      s--
    ;({ min, max } = bounds(s))
  }
  const depth = Math.max(min, Math.min(max, want))

  let parentId: string | null = null
  for (let i = s - 1; i >= 0 && depth > 0; i--) {
    if (rows[i].kind === "page" && rows[i].depth === depth - 1) {
      parentId = rows[i].id
      break
    }
  }
  const siblings = (
    parentId ? (findNode(roots, parentId)?.children ?? []) : roots
  )
    .map((n) => n.id)
    .filter((id) => id !== pageId)
  const before = new Set(rows.slice(0, s).map((r) => r.key))
  const shown = siblings.filter((id) =>
    rows.some((r) => r.key === `page:${id}`)
  )
  // A closed parent shows none of its children: the page goes last.
  const index =
    shown.length === 0
      ? siblings.length
      : siblings.filter((id) => before.has(`page:${id}`)).length

  const home = locate(roots, pageId)
  const unchanged = home?.parentId === parentId && home.index === index
  return { slot: s, depth, target: unchanged ? null : { parentId, index } }
}

/**
 * Where a file's gap opens when it goes to `ownerId` (null: the root): at its place by name among
 * that page's files, which come after its child pages. Null when the page is closed (its rows are
 * not shown; it opens after a short rest). `rows` must not hold the dragged file.
 */
export function fileSlot(
  rows: FlatRow[],
  ownerId: string | null,
  open: boolean,
  name: string,
  nameOf: (fileId: string) => string
): number | null {
  if (ownerId && !open) return null
  const ownerAt = ownerId
    ? rows.findIndex((r) => r.key === `page:${ownerId}`)
    : -1
  if (ownerId && ownerAt < 0) return null
  const ownerDepth = ownerId ? rows[ownerAt].depth : -1
  let end = ownerAt + 1
  while (end < rows.length && rows[end].depth > ownerDepth) end++
  for (let i = ownerAt + 1; i < end; i++) {
    const r = rows[i]
    if (
      r.kind === "file" &&
      r.parentId === ownerId &&
      compareNames(name, nameOf(r.id)) < 0
    )
      return i
  }
  return end
}

function findNode(nodes: TreeNode[], id: string): TreeNode | null {
  for (const n of nodes) {
    if (n.id === id) return n
    const hit = findNode(n.children, id)
    if (hit) return hit
  }
  return null
}

function locate(
  nodes: TreeNode[],
  id: string,
  parentId: string | null = null
): { parentId: string | null; index: number } | null {
  const index = nodes.findIndex((n) => n.id === id)
  if (index >= 0) return { parentId, index }
  for (const n of nodes) {
    const hit = locate(n.children, id, n.id)
    if (hit) return hit
  }
  return null
}
