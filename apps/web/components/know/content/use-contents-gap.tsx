"use client"

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type RefObject,
} from "react"

import type { GapResolver, TreeDrop } from "@/components/know/space/space-dnd"
import { contentsSlot, pageUnder, type ContentsRow } from "@/lib/contents-gap"
import {
  createDragStore,
  useDragSelector,
  type DragStore,
} from "@/lib/drag-store"
import type { PageTreeNode } from "@/lib/know-api"
import type { TreeNode } from "@/lib/page-tree"
import { pageTitle } from "@/lib/page-title"
import { resolveSpaceDrop } from "@/lib/space-drop"
import { slotAt } from "@/lib/tree-gap"

export interface ContentsGapState {
  offsets: Map<string, number>
  hidden: Set<string>
  gap: { top: number; height: number } | null
  /** A page row the pointer rested on: the drop goes inside it. */
  into: string | null
}

const EMPTY: ContentsGapState = {
  offsets: new Map(),
  hidden: new Set(),
  gap: null,
  into: null,
}
/** Resting this long in the middle of a page row puts the dragged item inside that page. */
const HOLD_MS = 600

const Ctx = createContext<DragStore<ContentsGapState> | null>(null)
export const ContentsGapProvider = Ctx.Provider

const NONE = createDragStore<ContentsGapState>(EMPTY)

/** A row's shift, whether it is folded away and whether it is the page being entered. */
export function useContentsRowGap(key: string) {
  const store = useContext(Ctx) ?? NONE
  const offset = useDragSelector(store, (s) => s.offsets.get(key) ?? 0)
  const hidden = useDragSelector(store, (s) => s.hidden.has(key))
  const dragging = useDragSelector(
    store,
    (s) => s.gap !== null || s.into !== null
  )
  const into = useDragSelector(store, (s) => s.into === key.slice(5))
  return { offset, hidden, dragging, into }
}

export function useContentsGapState<R>(select: (s: ContentsGapState) => R): R {
  return useDragSelector(useContext(Ctx) ?? NONE, select)
}

/**
 * "Contents" in manual order while something is dragged over it: pages make room among the pages
 * where the pointer is, a file at its place by name; resting on the middle of a page row instead
 * puts it inside that page. Rows are measured when the drag arrives and shifted by transforms.
 */
export function useContentsGap({
  container,
  rows,
  ownerPageId,
  pages,
  roots,
  can,
}: {
  container: RefObject<HTMLElement | null>
  rows: ContentsRow[]
  /** The page these are the contents of; null for the space root. */
  ownerPageId: string | null
  pages: PageTreeNode[]
  roots: TreeNode[]
  can: { edit: boolean; manage: boolean }
}) {
  const store = useMemo(() => createDragStore<ContentsGapState>(EMPTY), [])
  const latest = useRef({ rows, ownerPageId, pages, roots, can })
  useEffect(() => {
    latest.current = { rows, ownerPageId, pages, roots, can }
  })
  const resolver = useMemo<GapResolver>(() => {
    const boxes = new Map<string, { top: number; height: number }>()
    // Kept between moves of one drag; reset by `clear`.
    const mem: {
      measuredFor: string
      hold: {
        id: string | null
        since: number
        timer?: ReturnType<typeof setTimeout>
      }
      lastSlot: number | null
    } = { measuredFor: "", hold: { id: null, since: 0 }, lastSlot: null }

    const measure = (list: ContentsRow[]) => {
      const root = container.current
      if (!root) return
      const base = root.getBoundingClientRect().top
      boxes.clear()
      for (const r of list) {
        // The table and the compact list are both mounted; only the visible one counts.
        const el = [
          ...root.querySelectorAll<HTMLElement>(
            `[data-content-key="${r.key}"]`
          ),
        ].find((e) => e.offsetParent !== null)
        if (!el) continue
        const shift = store.get().offsets.get(r.key) ?? 0
        const rect = el.getBoundingClientRect()
        boxes.set(r.key, { top: rect.top - base - shift, height: rect.height })
      }
      mem.measuredFor = list.map((r) => r.key).join()
    }

    const clear = () => {
      clearTimeout(mem.hold.timer)
      mem.hold = { id: null, since: 0 }
      mem.lastSlot = null
      // A resize between drags can swap the table for the list with the same keys.
      mem.measuredFor = ""
      store.set(EMPTY)
    }

    const resolve: GapResolver["resolve"] = (
      item,
      _x,
      y,
      _fromSelf,
      retrack
    ) => {
      const { rows, ownerPageId, pages, roots, can } = latest.current
      const title = (id: string | null) =>
        id === null
          ? null
          : pageTitle(pages.find((p) => p.id === id)?.title ?? "")
      // A page into its own contents.
      if (item.kind === "page" && ownerPageId === item.id) {
        store.set(EMPTY)
        return {
          resolution: { kind: "refused", reason: "insideItself" },
          place: null,
        }
      }
      const root = container.current
      // Empty contents (a page used as a folder): no rows to make room among, it just goes in.
      if (!root || rows.length === 0) {
        store.set(EMPTY)
        return {
          resolution: resolveSpaceDrop(pages, roots, item, ownerPageId, can),
          place: title(ownerPageId),
        }
      }
      if (mem.measuredFor !== rows.map((r) => r.key).join()) measure(rows)
      const box = (r: ContentsRow) => boxes.get(r.key) ?? { top: 0, height: 0 }
      const py = y - root.getBoundingClientRect().top

      const key =
        item.kind === "page" ? `page:${item.id}` : `file:${item.doc.id}`
      const at = rows.findIndex((r) => r.key === key)
      const rest = at < 0 ? rows : rows.filter((_, i) => i !== at)
      const folded = at < 0 ? 0 : box(rows[at]).height
      const restBoxes = rest.map((r) => ({
        top: box(r).top - (at >= 0 && rows.indexOf(r) > at ? folded : 0),
        height: box(r).height,
      }))
      const height =
        (at >= 0 ? box(rows[at]).height : rows[0] ? box(rows[0]).height : 40) ||
        40
      // Resting in the middle of a page row: the drop goes inside that page. Read against the rows
      // where they are drawn (shifted by the gap), so resting on the gap never enters the row below.
      const shown = restBoxes.map((b, i) => ({
        top: b.top + (mem.lastSlot !== null && i >= mem.lastSlot ? height : 0),
        height: b.height,
      }))
      const candidate = pageUnder(rest, shown, py)
      if (candidate !== mem.hold.id) {
        clearTimeout(mem.hold.timer)
        mem.hold = {
          id: candidate,
          since: Date.now(),
          timer: candidate ? setTimeout(retrack, HOLD_MS) : undefined,
        }
      }
      if (candidate && Date.now() - mem.hold.since >= HOLD_MS) {
        const res = resolveSpaceDrop(pages, roots, item, candidate, can)
        // The dragged row stays folded away; only the gap closes, so the page under the pointer stays put.
        const offsets = new Map<string, number>()
        if (at >= 0)
          rest.forEach((r) => {
            if (rows.indexOf(r) > at) offsets.set(r.key, -folded)
          })
        mem.lastSlot = null
        store.set({
          offsets,
          hidden: new Set(at >= 0 ? [key] : []),
          gap: null,
          into: res?.kind === "move" ? candidate : null,
        })
        return { resolution: res, place: title(candidate) }
      }

      const asked = resolveSpaceDrop(pages, roots, item, ownerPageId, can)
      if (asked?.kind === "refused") {
        store.set(EMPTY)
        return { resolution: asked, place: null }
      }
      const slot = contentsSlot(
        rest,
        slotAt(restBoxes, py),
        item.kind === "page"
          ? { kind: "page" }
          : { kind: "file", name: item.doc.name }
      )
      let resolution: TreeDrop["resolution"] = asked
      if (item.kind === "page") {
        if (!can.edit) {
          store.set(EMPTY)
          return null
        }
        const index = slot
        const here = at >= 0 && rows[at].kind === "page"
        resolution =
          here && index === at
            ? null
            : {
                kind: "move",
                plan: {
                  kind: "page",
                  id: item.id,
                  target: { parentId: ownerPageId, index },
                },
              }
      }

      const gapTop =
        slot < rest.length
          ? restBoxes[slot].top
          : rest.length
            ? restBoxes[rest.length - 1].top + restBoxes[rest.length - 1].height
            : 0
      const offsets = new Map<string, number>()
      rest.forEach((r, i) => {
        const shift =
          (at >= 0 && rows.indexOf(r) > at ? -folded : 0) +
          (i >= slot ? height : 0)
        if (shift) offsets.set(r.key, shift)
      })
      mem.lastSlot = slot
      store.set({
        offsets,
        hidden: new Set(at >= 0 ? [key] : []),
        gap: { top: gapTop, height },
        into: null,
      })
      return { resolution, place: title(ownerPageId), gap: true }
    }

    return { resolve, clear }
  }, [store, container])
  return { store, resolver }
}

/** The room the rows make in "Contents": a dashed copy of what is dragged, sliding as it moves. */
export function ContentsGapGhost({ label }: { label: React.ReactNode }) {
  const gap = useContentsGapState((s) => s.gap)
  if (!gap) return null
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center gap-2 rounded-lg bg-primary/5 px-3 text-sm text-muted-foreground outline-1 -outline-offset-1 outline-primary/60 transition-transform duration-150 ease-out outline-dashed motion-reduce:transition-none"
      style={{ height: gap.height, transform: `translateY(${gap.top}px)` }}
    >
      {label}
    </div>
  )
}
