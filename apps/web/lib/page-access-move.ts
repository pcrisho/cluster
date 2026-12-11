import type { PageTreeNode } from "./know-api"

export interface RestrictedNodeRef {
  id: string
  title: string
}

export type InheritanceChange =
  | { kind: "entering"; ancestor: RestrictedNodeRef }
  | { kind: "leaving"; ancestor: RestrictedNodeRef }
  | { kind: "switching"; from: RestrictedNodeRef; to: RestrictedNodeRef }

/** Walks upward from `startId` (inclusive) to find the nearest restricted ancestor. */
export function nearestRestrictedAncestor(
  pages: readonly Pick<
    PageTreeNode,
    "id" | "parentId" | "title" | "restricted"
  >[],
  startId: string | null
): RestrictedNodeRef | null {
  const byId = new Map(pages.map((p) => [p.id, p]))
  const seen = new Set<string>()
  let cursor = startId
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor)
    const node = byId.get(cursor)
    if (!node) return null
    if (node.restricted) return { id: node.id, title: node.title }
    cursor = node.parentId
  }
  return null
}

/**
 * Returns how moving `pageId` under `newParentId` changes its inherited restriction,
 * or null when the effective inherited restriction does not change.
 */
export function detectInheritanceChange(
  pages: readonly Pick<
    PageTreeNode,
    "id" | "parentId" | "title" | "restricted"
  >[],
  pageId: string,
  newParentId: string | null
): InheritanceChange | null {
  const page = pages.find((p) => p.id === pageId)
  if (!page || page.parentId === newParentId) return null

  const from = nearestRestrictedAncestor(pages, page.parentId)
  const to = nearestRestrictedAncestor(pages, newParentId)
  if ((from?.id ?? null) === (to?.id ?? null)) return null

  if (!from && to) return { kind: "entering", ancestor: to }
  if (from && !to) return { kind: "leaving", ancestor: from }
  return { kind: "switching", from: from!, to: to! }
}
