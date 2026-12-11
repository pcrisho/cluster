import type { DocumentListItem } from "@/lib/documents/types"
import type { PageTreeNode } from "@/lib/know-api"
import {
  ancestorIds,
  planDrop,
  type MoveTarget,
  type TreeNode,
} from "@/lib/page-tree"

/** What is dragged in a space: a page (with everything under it) or a file. */
export type DragItem =
  | { kind: "page"; id: string }
  | { kind: "file"; doc: DocumentListItem }

/**
 * Where it can land: the page tree or "Contents" in manual order (the place comes from the pointer,
 * see `lib/tree-gap.ts` and `lib/contents-gap.ts`), or "into" a page or the space root (Contents
 * sorted by name or date: a page row, or the section itself).
 */
export type DropTarget =
  | { kind: "tree" }
  | { kind: "contents" }
  | { kind: "into"; pageId: string | null }

export type DropPlan =
  | { kind: "page"; id: string; target: MoveTarget }
  | { kind: "file"; doc: DocumentListItem; pageId: string | null }

/** Why a target is refused; each is `know.dnd.<reason>`. */
export type DropRefusal = "insideItself" | "rootManagersOnly"

export type DropResolution =
  | { kind: "move"; plan: DropPlan }
  | { kind: "refused"; reason: DropRefusal }

/**
 * What dropping `item` into a page (or the root: null) does. Null when it would change nothing
 * (where it already is): nothing is shown. A refusal is shown with its reason. The tree decides
 * its own places (`lib/tree-gap.ts`) and uses this for the root rule.
 */
export function resolveSpaceDrop(
  pages: PageTreeNode[],
  roots: TreeNode[],
  item: DragItem,
  pageId: string | null,
  can: { edit: boolean; manage: boolean }
): DropResolution | null {
  if (item.kind === "file") {
    if (item.doc.pageId === pageId) return null
    if (pageId === null && !can.manage)
      return { kind: "refused", reason: "rootManagersOnly" }
    if (!can.edit) return null
    return { kind: "move", plan: { kind: "file", doc: item.doc, pageId } }
  }

  if (!can.edit) return null
  if (pageId === item.id) return null
  if (pageId && ancestorIds(pages, pageId).includes(item.id))
    return { kind: "refused", reason: "insideItself" }
  const moved = pageId
    ? planDrop(roots, item.id, pageId, "inside")
    : roots.some((n) => n.id === item.id)
      ? null
      : { parentId: null, index: roots.length }
  return moved
    ? { kind: "move", plan: { kind: "page", id: item.id, target: moved } }
    : null
}
