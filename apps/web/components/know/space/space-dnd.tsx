"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type Modifier,
} from "@dnd-kit/core"
import { toast } from "sonner"
import { useTranslations } from "next-intl"

import { useSpace } from "@/components/know/space/space-context"
import { useMoveFile } from "@/components/know/content/use-move-file"
import { MoveVisibilityConfirmDialog } from "@/components/know/page/move-visibility-confirm-dialog"
import { DragChip } from "@/components/settings/drag-chip"
import { EntityGlyph } from "@/components/shared/entity-glyph"
import { ApiError, getErrorMessage } from "@/lib/api"
import { DocumentIcon } from "@/lib/documents/utils"
import { knowApi } from "@/lib/know-api"
import {
  detectInheritanceChange,
  type InheritanceChange,
} from "@/lib/page-access-move"
import { buildTree, type MoveTarget } from "@/lib/page-tree"
import { pageTitle } from "@/lib/page-title"
import {
  resolveSpaceDrop,
  type DragItem,
  type DropResolution,
  type DropTarget,
} from "@/lib/space-drop"

export type { DragItem, DropTarget } from "@/lib/space-drop"

/** What the tree says about a drop over it: what happens, and the page it lands in (null: root). */
export interface TreeDrop {
  resolution: DropResolution | null
  place: string | null
  /** A gap is open where it lands: the dashed copy says it all, so no copy follows the pointer. */
  gap?: boolean
}

/**
 * The tree and "Contents" (in manual order) work out their own places from the pointer: they know
 * their rows. `retrack` asks for a fresh answer without a pointer move (a rest that ends).
 */
export interface GapResolver {
  resolve: (
    item: DragItem,
    x: number,
    y: number,
    fromSelf: boolean,
    retrack: () => void
  ) => TreeDrop | null
  clear: () => void
}
export type GapArea = "tree" | "contents"

interface DndState {
  active: DragItem | null
  /** The droppable under the pointer when dropping there does something (or is refused). */
  over: { id: string; refused: boolean } | null
  /** The page or file that just landed, for a moment (rows flash). */
  landedId: string | null
  /** Moves a page in the tree at once, then asks the API; rolls back with the reason if refused. */
  movePage: (id: string, target: MoveTarget) => Promise<void>
  /** The tree and "Contents" hand over how they resolve drops over them (null when they go). */
  registerGap: (area: GapArea, resolver: GapResolver | null) => void
}

const Ctx = createContext<DndState>({
  active: null,
  over: null,
  landedId: null,
  movePage: async () => {},
  registerGap: () => {},
})

export const useSpaceDnd = () => useContext(Ctx)

const MOUSE = { activationConstraint: { distance: 5 } }
const TOUCH = { activationConstraint: { delay: 250, tolerance: 5 } }
const LANDED_MS = 1000
/** The copy sits a little below and right of where it was grabbed, so the gap it opens stays in view. */
const BESIDE_POINTER: Modifier = ({ transform }) => ({
  ...transform,
  x: transform.x + 16,
  y: transform.y + 22,
})

/** A row under the pointer wins over the "Contents" section that holds it. */
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  const rows = hits.filter((h) => !String(h.id).startsWith("owner:"))
  return rows.length ? rows : hits
}

/**
 * One drag-and-drop context for a space: the page tree and "Contents" share it, so pages and
 * files move between them as well as inside each. The copy under the pointer says what dropping
 * does, or why it cannot; a target that would change nothing shows nothing.
 */
export function SpaceDnd({ children }: { children: ReactNode }) {
  const t = useTranslations("know.space")
  const td = useTranslations("know.dnd")
  const { pages, canEdit, canManage, movePageLocal, refreshTree } = useSpace()
  const moveFile = useMoveFile()
  const roots = useMemo(() => buildTree(pages), [pages])
  const sensors = useSensors(
    useSensor(MouseSensor, MOUSE),
    useSensor(TouchSensor, TOUCH)
  )
  const [active, setActive] = useState<DragItem | null>(null)
  const [over, setOver] = useState<DndState["over"]>(null)
  const [gapShown, setGapShown] = useState(false)
  const [hint, setHint] = useState<{ text: string; refused: boolean } | null>(
    null
  )
  const [landedId, setLandedId] = useState<string | null>(null)
  const landedTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const gaps = useRef<Record<GapArea, GapResolver | null>>({
    tree: null,
    contents: null,
  })
  const registerGap = useCallback((area: GapArea, r: GapResolver | null) => {
    gaps.current[area] = r
  }, [])
  const clearGaps = () => {
    gaps.current.tree?.clear()
    gaps.current.contents?.clear()
  }
  // The last thing a gap area said, so the drop does exactly what was shown.
  const treeDrop = useRef<TreeDrop | null>(null)
  // The last move, to answer again when a rest ends without the pointer moving.
  const lastMove = useRef<DragMoveEvent | null>(null)
  const retrack = useRef(() => {})
  // The real pointer: dnd-kit's start + delta drifts once the tree auto-scrolls.
  const pointer = useRef({ x: 0, y: 0 })
  useEffect(() => {
    if (!active) return
    const track = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY }
    }
    window.addEventListener("pointermove", track, { passive: true })
    return () => window.removeEventListener("pointermove", track)
  }, [active])
  useEffect(() => () => clearTimeout(landedTimer.current), [])
  const land = (id: string) => {
    clearTimeout(landedTimer.current)
    setLandedId(id)
    landedTimer.current = setTimeout(() => setLandedId(null), LANDED_MS)
  }

  const [pendingMove, setPendingMove] = useState<{
    id: string
    target: MoveTarget
    change: InheritanceChange
  } | null>(null)

  const commitMovePage = useCallback(
    async (id: string, target: MoveTarget) => {
      const { undo, done } = movePageLocal(id, target)
      try {
        await knowApi.movePage(id, target)
        done()
        await refreshTree()
      } catch (err) {
        undo()
        done()
        toast.error(
          err instanceof ApiError ? getErrorMessage(err) : t("moveFailed")
        )
      }
    },
    [movePageLocal, refreshTree, t]
  )

  const movePage = useCallback(
    async (id: string, target: MoveTarget) => {
      const change = detectInheritanceChange(pages, id, target.parentId)
      if (change) {
        setPendingMove({ id, target, change })
        return
      }
      await commitMovePage(id, target)
    },
    [pages, commitMovePage]
  )

  const can = { edit: canEdit, manage: canManage }

  const describe = (res: DropResolution, place: string | null): string =>
    res.kind === "refused"
      ? td(res.reason)
      : place === null
        ? td("toRoot")
        : td("inside", { name: place })

  const track = (event: DragMoveEvent) => {
    const { active: a, over: o, activatorEvent } = event
    const item = a.data.current?.item as DragItem | undefined
    const target = o?.data.current?.target as DropTarget | undefined
    lastMove.current = event
    if (target?.kind !== "tree") gaps.current.tree?.clear()
    if (target?.kind !== "contents") gaps.current.contents?.clear()
    treeDrop.current = null
    if (!item || !o || !target) {
      setGapShown(false)
      setOver(null)
      return setHint(null)
    }
    let result: DropResolution | null
    let place: string | null
    if (target.kind === "tree" || target.kind === "contents") {
      if (pointer.current.x === 0 && activatorEvent instanceof PointerEvent)
        pointer.current = {
          x: activatorEvent.clientX,
          y: activatorEvent.clientY,
        }
      const drop = gaps.current[target.kind]?.resolve(
        item,
        pointer.current.x,
        pointer.current.y,
        String(a.id).startsWith(target.kind === "tree" ? "tree-" : "contents-"),
        () => retrack.current()
      )
      treeDrop.current = drop ?? null
      result = drop?.resolution ?? null
      place = drop?.place ?? null
    } else {
      result = resolveSpaceDrop(pages, roots, item, target.pageId, can)
      place =
        target.pageId === null
          ? null
          : pageTitle(pages.find((p) => p.id === target.pageId)?.title ?? "")
    }
    setGapShown(
      (target.kind === "tree" || target.kind === "contents") &&
        !!treeDrop.current?.gap
    )
    if (!result) {
      setOver(null)
      return setHint(null)
    }
    const refused = result.kind === "refused"
    const id = String(o.id)
    const text = describe(result, place)
    // Only on a change: every row reading the context would re-render on each pointer move.
    setOver((cur) =>
      cur?.id === id && cur.refused === refused ? cur : { id, refused }
    )
    setHint((cur) =>
      cur?.text === text && cur.refused === refused ? cur : { text, refused }
    )
  }

  useEffect(() => {
    retrack.current = () => {
      if (lastMove.current) track(lastMove.current)
    }
  })

  const reset = () => {
    setGapShown(false)
    clearGaps()
    lastMove.current = null
    pointer.current = { x: 0, y: 0 }
    setActive(null)
    setOver(null)
    setHint(null)
  }

  const finish = ({ active: a, over: o }: DragEndEvent) => {
    const item = a.data.current?.item as DragItem | undefined
    const target = o?.data.current?.target as DropTarget | undefined
    const result =
      !item || !target || !over || over.id !== String(o?.id)
        ? null
        : target.kind === "tree" || target.kind === "contents"
          ? (treeDrop.current?.resolution ?? null)
          : resolveSpaceDrop(pages, roots, item, target.pageId, can)
    treeDrop.current = null
    reset()
    if (result?.kind !== "move") return
    const { plan } = result
    if (plan.kind === "file") {
      land(plan.doc.id)
      void moveFile(plan.doc, plan.pageId)
    } else {
      land(plan.id)
      void movePage(plan.id, plan.target)
    }
  }

  const held =
    active?.kind === "page" ? pages.find((p) => p.id === active.id) : undefined

  return (
    <Ctx.Provider value={{ active, over, landedId, movePage, registerGap }}>
      <DndContext
        sensors={sensors}
        collisionDetection={collision}
        onDragStart={({ active: a }) =>
          setActive((a.data.current?.item as DragItem | undefined) ?? null)
        }
        onDragMove={track}
        onDragEnd={finish}
        onDragCancel={reset}
      >
        {children}
        <DragOverlay dropAnimation={null} modifiers={[BESIDE_POINTER]}>
          {active && !gapShown && (
            <DragChip
              invalid={hint?.refused}
              icon={
                active.kind === "file" ? (
                  <DocumentIcon
                    mimetype={active.doc.currentVersion.mimetype}
                    name={active.doc.name}
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                ) : (
                  <EntityGlyph
                    iconType={held?.iconType ?? "LUCIDE"}
                    icon={held?.icon ?? null}
                    emoji={held?.emoji ?? null}
                    className="shrink-0 text-muted-foreground"
                  />
                )
              }
              title={
                active.kind === "file"
                  ? active.doc.name
                  : pageTitle(held?.title ?? "")
              }
              hint={hint?.text}
              // As wide as the row it came from (the overlay takes its size), never wider than a tree row.
              className="w-full max-w-72"
            />
          )}
        </DragOverlay>
      </DndContext>
      <MoveVisibilityConfirmDialog
        open={pendingMove !== null}
        pageName={
          pendingMove
            ? (pages.find((p) => p.id === pendingMove.id)?.title ?? "")
            : ""
        }
        targetName={
          pendingMove?.target.parentId
            ? (pages.find((p) => p.id === pendingMove.target.parentId)?.title ??
              null)
            : null
        }
        change={pendingMove?.change ?? null}
        onCancel={() => setPendingMove(null)}
        onConfirm={() => {
          if (!pendingMove) return
          const { id, target } = pendingMove
          setPendingMove(null)
          land(id)
          void commitMovePage(id, target)
        }}
      />
    </Ctx.Provider>
  )
}
