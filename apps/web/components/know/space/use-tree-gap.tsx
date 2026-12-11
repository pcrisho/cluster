"use client"

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type RefObject,
} from "react"

import {
  createDragStore,
  useDragSelector,
  type DragStore,
} from "@/lib/drag-store"
import type { PageTreeNode } from "@/lib/know-api"
import type { TreeNode } from "@/lib/page-tree"
import { pageTitle } from "@/lib/page-title"
import { resolveSpaceDrop, type DragItem } from "@/lib/space-drop"
import {
  fileSlot,
  pageSlot,
  slotAt,
  withoutDragged,
  type FlatRow,
} from "@/lib/tree-gap"
import type { GapResolver, TreeDrop } from "@/components/know/space/space-dnd"

/** What the rows draw while something is dragged over the tree. */
export interface TreeGapState {
  /** Vertical shift of each row, in px. */
  offsets: Map<string, number>
  /** Rows that travel with the dragged page (or the dragged file): folded away. */
  hidden: Set<string>
  /** The gap: where it opens, its level and height. */
  gap: { top: number; depth: number; height: number } | null
  /** A closed page under the pointer: it opens after a short rest. */
  restingOn: string | null
  /** The page the dragged item lands in (null: the root, or no gap): highlighted with its guide. */
  parentId: string | null
}

const EMPTY: TreeGapState = {
  offsets: new Map(),
  hidden: new Set(),
  gap: null,
  restingOn: null,
  parentId: null,
}

/** The tree's `ul` puts 2 px between rows (`gap-0.5`). */
const ROW_GAP = 2
/** Horizontal indent per nesting level, in px: leaves 3 px clear after the parent's guide line. */
export const TREE_INDENT = 16
/** Pointer travel for one level, in px: wider than the 16 px indent, so the level is easy to pick. */
const LEVEL_STEP = 24

const Ctx = createContext<DragStore<TreeGapState> | null>(null)
export const TreeGapProvider = Ctx.Provider

/** A row's shift and whether it is folded away; re-renders only when its own values change. */
export function useRowGap(key: string) {
  const store = useContext(Ctx)!
  const offset = useDragSelector(store, (s) => s.offsets.get(key) ?? 0)
  const hidden = useDragSelector(store, (s) => s.hidden.has(key))
  const dragging = useDragSelector(store, (s) => s.gap !== null)
  return { offset, hidden, dragging }
}

export function useGapState<R>(select: (s: TreeGapState) => R): R {
  return useDragSelector(useContext(Ctx)!, select)
}

/**
 * The tree's side of dragging: measures the rows when a drag reaches it, works out where the
 * dragged page or file would land (`lib/tree-gap.ts`), and opens the gap there by shifting rows
 * with transforms (their layout never changes, so the slot does not jump under the pointer).
 */
export function useTreeGap({
  container,
  rows,
  roots,
  pages,
  collapsed,
  names,
  can,
}: {
  container: RefObject<HTMLElement | null>
  rows: FlatRow[]
  roots: TreeNode[]
  pages: PageTreeNode[]
  collapsed: Set<string>
  names: Map<string, string>
  can: { edit: boolean; manage: boolean }
}) {
  const store = useMemo(() => createDragStore<TreeGapState>(EMPTY), [])
  const latest = useRef({ rows, roots, pages, collapsed, names, can })
  useEffect(() => {
    latest.current = { rows, roots, pages, collapsed, names, can }
  })
  const boxes = useRef(new Map<string, { top: number; height: number }>())
  const measuredFor = useRef("")
  // The pointer's x when the drag started over the tree (or entered it): the level moves from there.
  const refX = useRef<number | null>(null)

  const measure = (list: FlatRow[]) => {
    const root = container.current
    if (!root) return
    const base = root.getBoundingClientRect().top
    const shifts = store.get().offsets
    boxes.current.clear()
    for (const r of list) {
      const el = root.querySelector<HTMLElement>(`[data-tree-key="${r.key}"]`)
      if (!el) continue
      // Where it is drawn, minus the shift the gap already gave it: its place in the layout.
      const rect = el.getBoundingClientRect()
      boxes.current.set(r.key, {
        top: rect.top - base - (shifts.get(r.key) ?? 0),
        height: rect.height,
      })
    }
    measuredFor.current = list.map((r) => r.key).join()
  }

  // The slot the reference x belongs to, for drags that come from Contents.
  const refSlot = useRef<number | null>(null)

  const clear = () => {
    refX.current = null
    refSlot.current = null
    measuredFor.current = ""
    store.set(EMPTY)
  }

  const resolve = (
    item: DragItem,
    x: number,
    y: number,
    fromTree: boolean
  ): TreeDrop | null => {
    const { rows, roots, pages, collapsed, names, can } = latest.current
    const root = container.current
    if (!root) return null
    if (measuredFor.current !== rows.map((r) => r.key).join()) measure(rows)
    const box = (r: FlatRow) =>
      boxes.current.get(r.key) ?? { top: 0, height: 0 }
    const py = y - root.getBoundingClientRect().top

    const key = item.kind === "page" ? `page:${item.id}` : `file:${item.doc.id}`
    const rest = withoutDragged(rows, key)
    const restKeys = new Set(rest.map((r) => r.key))
    const order = new Map(rows.map((r, i) => [r.key, i]))
    const restOrder = new Map(rest.map((r, i) => [r.key, i]))
    const moving = rows.filter((r) => !restKeys.has(r.key))
    const firstMoving = moving.length ? order.get(moving[0].key)! : -1
    const folded = moving.length
      ? box(moving[moving.length - 1]).top +
        box(moving[moving.length - 1]).height +
        ROW_GAP -
        box(moving[0]).top
      : 0
    const after = (r: FlatRow) =>
      firstMoving >= 0 && order.get(r.key)! > firstMoving
    // Where each remaining row sits once the dragged rows fold away.
    const restBoxes = rest.map((r) => ({
      top: box(r).top - (after(r) ? folded : 0),
      height: box(r).height,
    }))
    const under = rest.find(
      (_, i) =>
        py >= restBoxes[i].top &&
        py < restBoxes[i].top + restBoxes[i].height + ROW_GAP
    )
    const restingOn =
      under?.kind === "page" && collapsed.has(under.id) ? under.id : null
    const height =
      (moving[0]
        ? box(moving[0]).height
        : rows[0]
          ? box(rows[0]).height
          : 32) || 32

    let slot: number | null
    let depth = 0
    let result: TreeDrop["resolution"] = null
    let place: string | null = null
    if (item.kind === "page") {
      if (!can.edit) return publish(null)
      const s = slotAt(restBoxes, py)
      const prev = rest[s - 1]
      const base = fromTree
        ? (rows.find((r) => r.key === key)?.depth ?? 0)
        : prev
          ? prev.kind === "page"
            ? prev.depth
            : prev.depth - 1
          : 0
      // From the tree the level moves with the pointer from where the drag started. From Contents
      // the pointer arrives sideways: at each new slot the level starts as the sibling of the row
      // above, measured from the leftmost point reached there, and moving right from it nests.
      if (!fromTree) {
        if (refSlot.current !== s) {
          refSlot.current = s
          refX.current = x
        } else refX.current = Math.min(refX.current ?? x, x)
      }
      refX.current ??= x
      const want = base + Math.round((x - refX.current) / LEVEL_STEP)
      const ps = pageSlot(rest, s, want, roots, item.id)
      slot = ps.slot
      depth = ps.depth
      place = parentAt(rest, ps.slot, ps.depth)
      if (ps.target)
        result = {
          kind: "move",
          plan: { kind: "page", id: item.id, target: ps.target },
        }
    } else {
      const owner = under
        ? under.kind === "page"
          ? under.id
          : under.parentId
        : null
      result = resolveSpaceDrop(pages, roots, item, owner, can)
      if (result?.kind === "refused") return publish(null, result)
      place = owner
      const open = owner ? !collapsed.has(owner) : true
      slot = fileSlot(
        rest,
        owner,
        open,
        item.doc.name,
        (id) => names.get(id) ?? ""
      )
      depth = owner
        ? (rest.find((r) => r.key === `page:${owner}`)?.depth ?? -1) + 1
        : 0
    }
    return publish(slot, result)

    function publish(
      s: number | null,
      res: TreeDrop["resolution"] = result
    ): TreeDrop | null {
      if (s === null) {
        store.set({ ...EMPTY, restingOn })
      } else {
        const gapTop =
          s < rest.length
            ? restBoxes[s].top
            : rest.length
              ? restBoxes[rest.length - 1].top +
                restBoxes[rest.length - 1].height +
                ROW_GAP
              : 0
        const offsets = new Map<string, number>()
        rows.forEach((r) => {
          if (!restKeys.has(r.key)) return
          const i = restOrder.get(r.key)!
          const shift =
            (after(r) ? -folded : 0) + (i >= s ? height + ROW_GAP : 0)
          if (shift) offsets.set(r.key, shift)
        })
        store.set({
          offsets,
          hidden: new Set(moving.map((r) => r.key)),
          gap: { top: gapTop, depth, height },
          restingOn,
          parentId: place,
        })
      }
      const name = place
        ? pageTitle(pages.find((p) => p.id === place)?.title ?? "")
        : null
      return {
        resolution: res,
        place: res?.kind === "refused" ? null : name,
        gap: s !== null,
      }
    }
  }

  const resolver: GapResolver = { resolve, clear }
  return { store, resolver }
}

/** The page a page dropped at `slot` with `depth` goes into (null: the root). */
function parentAt(rows: FlatRow[], slot: number, depth: number): string | null {
  for (let i = slot - 1; i >= 0 && depth > 0; i--)
    if (rows[i].kind === "page" && rows[i].depth === depth - 1)
      return rows[i].id
  return null
}
