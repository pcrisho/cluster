"use client"

import { useRef, useState, type PointerEvent } from "react"
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react"
import { Maximize2Icon } from "lucide-react"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { getImageUrl } from "@/lib/images"
import { cn } from "@/lib/utils"

const MIN_WIDTH = 25
const MAX_WIDTH = 100

function clampWidth(value: number): number {
  return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(value)))
}

export function ImageBlockView({
  node,
  editor,
  selected,
  updateAttributes,
}: NodeViewProps) {
  const t = useTranslations("editor.image")
  const editable = editor.isEditable
  const src = getImageUrl(node.attrs.src as string | null | undefined) ?? ""
  const alt = typeof node.attrs.alt === "string" ? node.attrs.alt : ""
  const storedWidth =
    typeof node.attrs.width === "number" ? node.attrs.width : null
  const storedCaption =
    typeof node.attrs.caption === "string" ? node.attrs.caption : ""

  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const [captionDraft, setCaptionDraft] = useState<string | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const figureRef = useRef<HTMLDivElement>(null)
  const dragStateRef = useRef<{
    side: "left" | "right"
    startX: number
    startWidthPx: number
    parentWidthPx: number
    latestPct: number
  } | null>(null)

  const captionValue = captionDraft ?? storedCaption
  const activeWidth = dragWidth ?? storedWidth

  const startResize = (
    side: "left" | "right",
    event: PointerEvent<HTMLButtonElement>
  ) => {
    if (!editable) return
    event.preventDefault()
    event.stopPropagation()
    const figureEl = figureRef.current
    const containerEl = containerRef.current
    if (!figureEl || !containerEl) return
    const parentWidthPx = containerEl.getBoundingClientRect().width
    const startWidthPx = figureEl.getBoundingClientRect().width
    if (parentWidthPx <= 0) return

    event.currentTarget.setPointerCapture(event.pointerId)
    const initialPct = clampWidth((startWidthPx / parentWidthPx) * 100)
    dragStateRef.current = {
      side,
      startX: event.clientX,
      startWidthPx,
      parentWidthPx,
      latestPct: initialPct,
    }
    setDragWidth(initialPct)
  }

  const moveResize = (event: PointerEvent<HTMLButtonElement>) => {
    const state = dragStateRef.current
    if (!state) return
    const delta =
      state.side === "right"
        ? event.clientX - state.startX
        : state.startX - event.clientX
    // Images are centered, so dragging one side adjusts total width symmetrically.
    const nextPx = state.startWidthPx + delta * 2
    const nextPct = clampWidth((nextPx / state.parentWidthPx) * 100)
    state.latestPct = nextPct
    setDragWidth(nextPct)
  }

  const endResize = (event: PointerEvent<HTMLButtonElement>) => {
    const state = dragStateRef.current
    if (!state) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    const finalPct = state.latestPct
    dragStateRef.current = null
    setDragWidth(null)
    updateAttributes({ width: finalPct >= 99 ? null : finalPct })
  }

  const resetWidth = () => {
    if (!editable) return
    updateAttributes({ width: null })
  }

  const commitCaption = () => {
    if (captionDraft === null) return
    const next = captionDraft.trim() || null
    setCaptionDraft(null)
    if (next !== (storedCaption || null)) {
      updateAttributes({ caption: next })
    }
  }

  const showCaptionInput = editable && (selected || captionValue.length > 0)

  return (
    <NodeViewWrapper
      as="figure"
      ref={containerRef}
      contentEditable={false}
      className="not-prose my-4 flex flex-col items-center"
    >
      <div
        ref={figureRef}
        style={activeWidth ? { width: `${activeWidth}%` } : undefined}
        className={cn("group relative max-w-full", !activeWidth && "w-fit")}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- resolved storage/external URL from TipTap node */}
        <img
          src={src}
          alt={alt}
          draggable={false}
          onClick={!editable ? () => setPreviewOpen(true) : undefined}
          className={cn(
            "block h-auto w-full rounded-lg border border-border/60 transition-shadow",
            selected && editable && "ring-2 ring-primary ring-offset-2",
            !editable && "cursor-zoom-in"
          )}
        />

        <Button
          type="button"
          variant="secondary"
          size="icon-xs"
          aria-label={t("expand")}
          title={t("expand")}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            setPreviewOpen(true)
          }}
          className="absolute top-2 right-2 opacity-0 shadow-xs transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
        >
          <Maximize2Icon className="size-3.5" />
        </Button>

        {dragWidth !== null ? (
          <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-md border bg-popover px-2 py-0.5 font-mono text-2xs font-medium text-popover-foreground tabular-nums shadow-sm">
            {dragWidth}%
          </span>
        ) : null}

        {editable ? (
          <>
            <button
              type="button"
              aria-label={t("resizeLeft")}
              title={t("resizeHint")}
              onPointerDown={(e) => startResize("left", e)}
              onPointerMove={moveResize}
              onPointerUp={endResize}
              onPointerCancel={endResize}
              onDoubleClick={resetWidth}
              className={cn(
                "absolute top-1/2 left-1.5 flex h-12 w-2.5 -translate-y-1/2 cursor-ew-resize touch-none items-center justify-center rounded-full border bg-background/90 shadow-xs transition-opacity",
                selected || dragWidth !== null
                  ? "opacity-100"
                  : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              )}
            >
              <span className="h-6 w-0.5 rounded-full bg-muted-foreground/70" />
            </button>
            <button
              type="button"
              aria-label={t("resizeRight")}
              title={t("resizeHint")}
              onPointerDown={(e) => startResize("right", e)}
              onPointerMove={moveResize}
              onPointerUp={endResize}
              onPointerCancel={endResize}
              onDoubleClick={resetWidth}
              className={cn(
                "absolute top-1/2 right-1.5 flex h-12 w-2.5 -translate-y-1/2 cursor-ew-resize touch-none items-center justify-center rounded-full border bg-background/90 shadow-xs transition-opacity",
                selected || dragWidth !== null
                  ? "opacity-100"
                  : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              )}
            >
              <span className="h-6 w-0.5 rounded-full bg-muted-foreground/70" />
            </button>
          </>
        ) : null}
      </div>

      {showCaptionInput ? (
        <input
          type="text"
          value={captionValue}
          maxLength={500}
          placeholder={t("captionPlaceholder")}
          aria-label={t("captionLabel")}
          onChange={(e) => setCaptionDraft(e.target.value)}
          onBlur={commitCaption}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              commitCaption()
              editor.commands.focus()
            }
          }}
          className="mt-1.5 w-full max-w-md bg-transparent text-center text-xs text-muted-foreground placeholder:text-muted-foreground/60 focus-visible:text-foreground focus-visible:outline-none"
        />
      ) : !editable && storedCaption ? (
        <figcaption className="mt-1.5 max-w-md text-center text-xs text-muted-foreground">
          {storedCaption}
        </figcaption>
      ) : null}

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden p-4 sm:max-w-4xl">
          <DialogTitle className="sr-only">
            {storedCaption || alt || t("previewTitle")}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t("previewDescription")}
          </DialogDescription>
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto">
            {/* eslint-disable-next-line @next/next/no-img-element -- full-size preview of editor image */}
            <img
              src={src}
              alt={alt}
              className="max-h-[calc(100dvh-8rem)] max-w-full rounded-lg object-contain"
            />
          </div>
          {storedCaption ? (
            <p className="text-center text-xs text-muted-foreground">
              {storedCaption}
            </p>
          ) : null}
        </DialogContent>
      </Dialog>
    </NodeViewWrapper>
  )
}
