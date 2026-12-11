"use client"

import { useRef, useState, type CSSProperties, type PointerEvent } from "react"
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react"
import { isAllowedLinkHref } from "@cluster/editor-schema"
import {
  ExternalLinkIcon,
  PencilIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import { EMBED_HEIGHT, embedFrame } from "@/lib/rich-text/embeds"
import { cn } from "@/lib/utils"

const SIDES = ["left", "right"] as const
const MIN_WIDTH = 25
const MAX_WIDTH = 100
// A frame is never narrower than 28rem (or its column): a smaller video is hard to watch (owner, 2026-12-10).
const MIN_PX = 448
const minWidth = (parentPx: number) =>
  Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, (MIN_PX / parentPx) * 100))

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Math.round(value)))

type Drag =
  | {
      kind: "width"
      side: "left" | "right"
      startX: number
      startPx: number
      parentPx: number
      latest: number
    }
  | { kind: "height"; startY: number; startPx: number; latest: number }

export function EmbedBlockView({
  node,
  editor,
  selected,
  getPos,
  updateAttributes,
  deleteNode,
}: NodeViewProps) {
  const t = useTranslations("editor.embed")
  const editable = editor.isEditable
  const frame = embedFrame(node.attrs)
  const storedWidth =
    typeof node.attrs.width === "number" ? node.attrs.width : null
  const storedCaption =
    typeof node.attrs.caption === "string" ? node.attrs.caption : ""

  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const [dragHeight, setDragHeight] = useState<number | null>(null)
  const [captionDraft, setCaptionDraft] = useState<string | null>(null)
  const containerRef = useRef<HTMLElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<Drag | null>(null)

  const width = dragWidth ?? storedWidth
  const height = dragHeight ?? frame?.height ?? null
  const captionValue = captionDraft ?? storedCaption

  const startDrag = (
    event: PointerEvent<HTMLButtonElement>,
    kind: "width" | "height",
    side: "left" | "right" = "right"
  ) => {
    const box = boxRef.current?.getBoundingClientRect()
    const parent = containerRef.current?.getBoundingClientRect()
    if (!editable || !box || !parent || parent.width <= 0) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    if (kind === "width") {
      const latest = clamp(
        (box.width / parent.width) * 100,
        minWidth(parent.width),
        MAX_WIDTH
      )
      dragRef.current = {
        kind,
        side,
        startX: event.clientX,
        startPx: box.width,
        parentPx: parent.width,
        latest,
      }
      setDragWidth(latest)
    } else {
      const latest = height ?? EMBED_HEIGHT.default
      dragRef.current = {
        kind,
        startY: event.clientY,
        startPx: latest,
        latest,
      }
      setDragHeight(latest)
    }
  }

  const moveDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag) return
    if (drag.kind === "width") {
      const delta =
        drag.side === "right"
          ? event.clientX - drag.startX
          : drag.startX - event.clientX
      // Centered, so one side moves both edges.
      drag.latest = clamp(
        ((drag.startPx + delta * 2) / drag.parentPx) * 100,
        minWidth(drag.parentPx),
        MAX_WIDTH
      )
      setDragWidth(drag.latest)
    } else {
      drag.latest = clamp(
        drag.startPx + event.clientY - drag.startY,
        EMBED_HEIGHT.min,
        EMBED_HEIGHT.max
      )
      setDragHeight(drag.latest)
    }
  }

  const endDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    dragRef.current = null
    setDragWidth(null)
    setDragHeight(null)
    if (drag.kind === "width") {
      updateAttributes({ width: drag.latest >= 99 ? null : drag.latest })
    } else {
      updateAttributes({ height: drag.latest })
    }
  }

  const commitCaption = () => {
    if (captionDraft === null) return
    const next = captionDraft.trim() || null
    setCaptionDraft(null)
    if (next !== (storedCaption || null)) updateAttributes({ caption: next })
  }

  const editUrl = () => {
    const pos = getPos()
    if (typeof pos === "number") editor.commands.openEmbedDialog(pos)
  }

  const resizeHandle = "hidden touch-none sm:flex"
  const handleVisibility =
    selected || dragWidth !== null || dragHeight !== null
      ? "opacity-100"
      : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"

  const url = typeof node.attrs.url === "string" ? node.attrs.url : ""

  return (
    <NodeViewWrapper
      as="figure"
      ref={containerRef}
      contentEditable={false}
      data-type="embed"
      className="not-prose my-4 flex flex-col items-center"
    >
      <div
        ref={boxRef}
        // Below `sm` the frame always takes the full width; the stored width applies from there.
        style={
          width
            ? ({ "--embed-width": `${width}%` } as CSSProperties)
            : undefined
        }
        className={cn(
          "group relative w-full max-w-full overflow-hidden rounded-lg border border-border/60 bg-card",
          width && "sm:w-[max(var(--embed-width),min(100%,28rem))]",
          selected && editable && "ring-2 ring-primary ring-offset-2"
        )}
      >
        <div className="flex items-center gap-1 border-b border-border/60 px-2 py-1">
          <span className="min-w-0 flex-1 truncate text-xs font-medium text-muted-foreground">
            {frame?.label ?? t("unavailable")}
          </span>
          {frame ? (
            <Button asChild variant="ghost" size="icon-xs">
              <a
                href={frame.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("openInNewTab")}
                title={t("openInNewTab")}
              >
                <ExternalLinkIcon />
              </a>
            </Button>
          ) : null}
          {editable ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("editUrl")}
                title={t("editUrl")}
                onClick={editUrl}
              >
                <PencilIcon />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("remove")}
                title={t("remove")}
                onClick={() => deleteNode()}
              >
                <Trash2Icon />
              </Button>
            </>
          ) : null}
        </div>

        {frame ? (
          <div
            className={cn("relative w-full", !frame.height && "aspect-video")}
            style={height ? { height } : undefined}
          >
            <iframe
              src={frame.src}
              title={storedCaption || frame.label}
              loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
              allow="fullscreen; picture-in-picture; clipboard-write"
              allowFullScreen
              sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
              className={cn(
                "absolute inset-0 size-full border-0",
                // The frame would swallow the pointer while resizing.
                (dragWidth !== null || dragHeight !== null) &&
                  "pointer-events-none"
              )}
            />
          </div>
        ) : (
          <div className="flex items-start gap-2 p-3 text-sm text-muted-foreground">
            <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-warning" />
            <div className="min-w-0">
              <p>{t("invalid")}</p>
              {url && isAllowedLinkHref(url) ? (
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all underline"
                >
                  {url}
                </a>
              ) : (
                <span className="break-all">{url}</span>
              )}
            </div>
          </div>
        )}

        {dragWidth !== null || dragHeight !== null ? (
          <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-md border bg-popover px-2 py-0.5 font-mono text-2xs font-medium text-popover-foreground tabular-nums shadow-sm">
            {dragHeight !== null ? `${dragHeight}px` : `${dragWidth}%`}
          </span>
        ) : null}

        {editable && frame ? (
          <>
            {SIDES.map((side) => (
              <button
                key={side}
                type="button"
                aria-label={
                  side === "left" ? t("resizeLeft") : t("resizeRight")
                }
                title={t("resizeHint")}
                onPointerDown={(e) => startDrag(e, "width", side)}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onDoubleClick={() => updateAttributes({ width: null })}
                className={cn(
                  "absolute top-1/2 h-12 w-2.5 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-full border bg-background/90 shadow-xs transition-opacity",
                  side === "left" ? "left-1.5" : "right-1.5",
                  resizeHandle,
                  handleVisibility
                )}
              >
                <span className="h-6 w-0.5 rounded-full bg-muted-foreground/70" />
              </button>
            ))}
            {frame.resizableHeight ? (
              <button
                type="button"
                aria-label={t("resizeHeight")}
                title={t("resizeHeightHint")}
                onPointerDown={(e) => startDrag(e, "height")}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onDoubleClick={() => updateAttributes({ height: null })}
                className={cn(
                  "absolute bottom-1.5 left-1/2 h-2.5 w-12 -translate-x-1/2 cursor-ns-resize items-center justify-center rounded-full border bg-background/90 shadow-xs transition-opacity",
                  resizeHandle,
                  handleVisibility
                )}
              >
                <span className="h-0.5 w-6 rounded-full bg-muted-foreground/70" />
              </button>
            ) : null}
          </>
        ) : null}
      </div>

      {editable && (selected || captionValue.length > 0) ? (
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
    </NodeViewWrapper>
  )
}
