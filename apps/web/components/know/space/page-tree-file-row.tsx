"use client"

import { useDraggable } from "@dnd-kit/core"

import type { DocumentListItem } from "@/lib/documents/types"
import {
  FileActions,
  type FileActionHandlers,
} from "@/components/know/content/file-actions"
import { DocumentIcon } from "@/lib/documents/utils"
import { cn } from "@/lib/utils"
import { useFlash } from "@/hooks/use-flash"
import { useSpaceDnd } from "@/components/know/space/space-dnd"
import { TREE_INDENT, useRowGap } from "@/components/know/space/use-tree-gap"

/**
 * A file under its page (or at the root): a click opens the viewer, `⋯` has the same actions as in
 * "Contents", and it can be dragged to a page.
 */
export function TreeFileRow({
  doc,
  depth,
  canMove,
  handlers,
}: {
  doc: DocumentListItem
  depth: number
  /** May move, delete or version it (also what dragging needs). */
  canMove: boolean
  handlers: FileActionHandlers
}) {
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: `tree-file:${doc.id}`,
    data: { item: { kind: "file", doc } },
    disabled: !canMove,
  })
  const flash = useFlash<HTMLDivElement>(useSpaceDnd().landedId === doc.id)
  const gap = useRowGap(`file:${doc.id}`)
  return (
    <li role="treeitem" aria-selected={false}>
      <div
        ref={flash}
        data-tree-key={`file:${doc.id}`}
        className={cn(
          "group/row relative flex items-center rounded-md text-sm text-muted-foreground hover:bg-accent/60 hover:text-foreground",
          isDragging &&
            !gap.dragging &&
            "bg-muted/30 outline-1 -outline-offset-1 outline-border outline-dashed",
          gap.hidden && "opacity-0",
          gap.dragging &&
            "transition-transform duration-150 ease-out motion-reduce:transition-none"
        )}
        style={{
          marginLeft: depth * TREE_INDENT,
          transform: gap.offset ? `translateY(${gap.offset}px)` : undefined,
        }}
      >
        <button
          ref={(el) => setNodeRef(el)}
          {...attributes}
          {...listeners}
          type="button"
          onClick={() => handlers.onOpen(doc)}
          title={doc.name}
          className={cn(
            // The chevron column of page rows is 24 px: files line up with page titles.
            "flex w-full min-w-0 items-center gap-2 rounded-md py-1.5 pr-8 pl-6 text-left outline-none focus-visible:underline",
            isDragging && "opacity-40"
          )}
        >
          <DocumentIcon
            mimetype={doc.currentVersion.mimetype}
            name={doc.name}
            className="size-4 shrink-0"
          />
          <span className="truncate">{doc.name}</span>
        </button>
        <FileActions
          doc={doc}
          canWrite={canMove}
          handlers={handlers}
          triggerClassName="absolute right-1 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
        />
      </div>
    </li>
  )
}
