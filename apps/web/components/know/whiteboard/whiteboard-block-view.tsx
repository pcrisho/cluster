"use client"

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import {
  NodeViewWrapper,
  useEditorState,
  type NodeViewProps,
} from "@tiptap/react"
import { useTranslations } from "next-intl"
import { useTheme } from "next-themes"
import { EyeIcon, PencilIcon, ShapesIcon, Trash2Icon } from "lucide-react"
import { whiteboardPreviewUrl } from "@/lib/images"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
} from "@/components/ui/empty"
import { consumeAutoOpen } from "./auto-open"
import {
  WHITEBOARD_DEFAULT_HEIGHT,
  blockState,
  clampWhiteboardHeight,
  normalizeWhiteboardTitle,
} from "./whiteboard-block"
import { WhiteboardModal } from "./whiteboard-modal"

const KEYBOARD_RESIZE_STEP = 20

/**
 * An embedded board in a page: its cached preview (an <img>, never inline SVG) or an empty state,
 * inline title editing, height resize and buttons to open it. Excalidraw itself is only downloaded
 * when the board is opened.
 */
export function WhiteboardBlockView({
  node,
  editor,
  selected,
  updateAttributes,
  deleteNode,
}: NodeViewProps) {
  const t = useTranslations("know.whiteboard")
  const { resolvedTheme } = useTheme()
  const editable = useEditorState({
    editor,
    selector: ({ editor: current }) => current.isEditable,
  })
  const attrs = node.attrs as {
    whiteboardId: string
    title: string
    height: number
    previewRevision: number
  }
  const [open, setOpen] = useState(() => consumeAutoOpen(attrs.whiteboardId))
  const [titleDraft, setTitleDraft] = useState<string | null>(null)
  const [dragHeight, setDragHeight] = useState<number | null>(null)
  const dragRef = useRef<{
    startY: number
    startHeight: number
    latestHeight: number
  } | null>(null)

  const state = blockState(attrs, editable)
  const storedTitle = typeof attrs.title === "string" ? attrs.title : ""
  const titleValue = titleDraft ?? storedTitle
  const title = storedTitle || t("untitled")
  const storedHeight = clampWhiteboardHeight(
    typeof attrs.height === "number" ? attrs.height : WHITEBOARD_DEFAULT_HEIGHT
  )
  const height = dragHeight ?? storedHeight

  if (state.kind === "missing") return <NodeViewWrapper />

  const commitTitle = () => {
    if (titleDraft === null) return
    const next = normalizeWhiteboardTitle(titleDraft)
    setTitleDraft(null)
    if (next !== storedTitle) updateAttributes({ title: next })
  }

  const startResize = (event: PointerEvent<HTMLButtonElement>) => {
    if (!state.canEdit) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      startY: event.clientY,
      startHeight: storedHeight,
      latestHeight: storedHeight,
    }
    setDragHeight(storedHeight)
  }

  const moveResize = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag) return
    const next = clampWhiteboardHeight(
      drag.startHeight + (event.clientY - drag.startY)
    )
    drag.latestHeight = next
    setDragHeight(next)
  }

  const endResize = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    const finalHeight = drag.latestHeight
    dragRef.current = null
    setDragHeight(null)
    if (finalHeight !== storedHeight) updateAttributes({ height: finalHeight })
  }

  const handleResizeKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!state.canEdit) return
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault()
      const delta =
        event.key === "ArrowDown" ? KEYBOARD_RESIZE_STEP : -KEYBOARD_RESIZE_STEP
      const next = clampWhiteboardHeight(storedHeight + delta)
      if (next !== storedHeight) updateAttributes({ height: next })
    }
  }

  const handleVisibility =
    selected || dragHeight !== null
      ? "opacity-100"
      : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"

  return (
    <NodeViewWrapper className="not-prose my-4" data-drag-handle>
      <div
        className={cn(
          "group overflow-hidden rounded-lg border bg-card",
          selected && state.canEdit && "ring-2 ring-primary ring-offset-2"
        )}
      >
        <div className="relative">
          {state.kind === "preview" ? (
            <button
              type="button"
              className="block w-full cursor-zoom-in bg-background"
              onClick={() => setOpen(true)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- an authenticated API image, not a static asset */}
              <img
                src={whiteboardPreviewUrl(
                  attrs.whiteboardId,
                  resolvedTheme === "dark" ? "dark" : "light",
                  state.revision
                )}
                alt={t("previewAlt", { title })}
                className="mx-auto w-full object-contain"
                style={{ height }}
              />
            </button>
          ) : (
            <Empty className="border-0 py-10">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ShapesIcon />
                </EmptyMedia>
                <EmptyDescription>{t("empty")}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}

          {dragHeight !== null ? (
            <span className="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 rounded-md border bg-popover px-2 py-0.5 font-mono text-2xs font-medium text-popover-foreground tabular-nums shadow-sm">
              {`${dragHeight}px`}
            </span>
          ) : null}

          {state.canEdit && state.kind === "preview" ? (
            <button
              type="button"
              aria-label={t("resizeHeight")}
              title={t("resizeHeightHint")}
              onPointerDown={startResize}
              onPointerMove={moveResize}
              onPointerUp={endResize}
              onPointerCancel={endResize}
              onKeyDown={handleResizeKeyDown}
              onDoubleClick={() =>
                updateAttributes({ height: WHITEBOARD_DEFAULT_HEIGHT })
              }
              className={cn(
                "absolute bottom-1.5 left-1/2 hidden h-2.5 w-12 -translate-x-1/2 cursor-ns-resize touch-none items-center justify-center rounded-full border bg-background/90 shadow-xs transition-opacity sm:flex",
                handleVisibility
              )}
            >
              <span className="h-0.5 w-6 rounded-full bg-muted-foreground/70" />
            </button>
          ) : null}
        </div>
        <div className="flex items-center gap-1 border-t px-2 py-1.5">
          <ShapesIcon className="size-4 shrink-0 text-muted-foreground" />
          {state.canEdit ? (
            <input
              type="text"
              value={titleValue}
              maxLength={200}
              placeholder={t("untitled")}
              aria-label={t("titleInput")}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  commitTitle()
                  editor.commands.focus()
                } else if (e.key === "Escape") {
                  e.preventDefault()
                  setTitleDraft(null)
                  editor.commands.focus()
                }
              }}
              className="min-w-0 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none"
            />
          ) : (
            <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
              {title}
            </span>
          )}
          <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
            {state.canEdit ? (
              <PencilIcon data-icon="inline-start" />
            ) : (
              <EyeIcon data-icon="inline-start" />
            )}
            {state.canEdit ? t("edit") : t("view")}
          </Button>
          {state.canEdit && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("remove")}
              onClick={deleteNode}
            >
              <Trash2Icon />
            </Button>
          )}
        </div>
      </div>
      {open && (
        <WhiteboardModal
          boardId={attrs.whiteboardId}
          title={storedTitle}
          canWrite={state.canEdit}
          onClose={() => setOpen(false)}
          onPreview={(previewRevision) => updateAttributes({ previewRevision })}
        />
      )}
    </NodeViewWrapper>
  )
}
