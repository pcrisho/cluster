"use client"

import type { ReactNode } from "react"
import { useDraggable, useDroppable } from "@dnd-kit/core"

import { TableRow } from "@/components/ui/table"
import { useSpaceDnd, type DragItem } from "@/components/know/space/space-dnd"
import { cn } from "@/lib/utils"
import { useFlash } from "@/hooks/use-flash"
import { useContentsRowGap } from "./use-contents-gap"

import type { ContentRow } from "./content-rows"

/**
 * A row of "Contents" that can be dragged to the tree or onto a page row; a page row also takes
 * drops. `variant` keeps the table and the compact list (both mounted) from sharing ids.
 */
export function DragRow({
  row,
  variant,
  canDrag,
  manual,
  className,
  children,
}: {
  row: ContentRow
  variant: "table" | "list"
  canDrag: boolean
  /** Manual order: the section works out the place (gap); page rows are not drop targets. */
  manual: boolean
  className?: string
  children: ReactNode
}) {
  const item: DragItem =
    row.kind === "page"
      ? { kind: "page", id: row.id }
      : { kind: "file", doc: row.doc }
  const dropId = `row:${row.id}:${variant}`
  const {
    setNodeRef: dragRef,
    listeners,
    isDragging,
  } = useDraggable({
    id: `contents-${row.kind}:${row.id}:${variant}`,
    data: { item },
    disabled: !canDrag,
  })
  const { setNodeRef: dropRef } = useDroppable({
    id: dropId,
    data: { target: { kind: "into", pageId: row.id } },
    disabled: manual || row.kind !== "page",
  })
  const { over, landedId } = useSpaceDnd()
  const here = over?.id === dropId ? over : null
  const flash = useFlash<HTMLElement>(landedId === row.id)
  const gap = useContentsRowGap(`${row.kind}:${row.id}`)
  const ref = (el: HTMLElement | null) => {
    dragRef(el)
    dropRef(el)
    flash(el)
  }
  // Keyboard and screen readers use "Move to…"; the row keeps its own semantics.
  const props = {
    ref,
    ...listeners,
    "data-content-row": row.kind,
    "data-content-key": `${row.kind}:${row.id}`,
    style: gap.offset
      ? { transform: `translateY(${gap.offset}px)` }
      : undefined,
    className: cn(
      className,
      "transition-[background-color,box-shadow] duration-100 motion-reduce:transition-none",
      isDragging && !gap.dragging && "bg-muted/30 *:opacity-40",
      gap.hidden && "opacity-0",
      gap.dragging &&
        "transition-transform duration-150 ease-out motion-reduce:transition-none",
      gap.into && "bg-primary/10 ring-2 ring-primary ring-inset",
      here &&
        (here.refused
          ? "bg-danger-subtle ring-1 ring-danger-border ring-inset"
          : "bg-primary/10 ring-2 ring-primary ring-inset")
    ),
  }
  return variant === "table" ? (
    <TableRow {...props}>{children}</TableRow>
  ) : (
    <li {...props}>{children}</li>
  )
}
