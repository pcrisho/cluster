"use client"

import { useEffect, useState, type RefObject } from "react"
import type { Editor } from "@tiptap/react"
import { MessageSquarePlusIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import {
  captureAnchorFromEditor,
  MAX_ANCHOR_CONTEXT,
  MAX_ANCHOR_QUOTE,
  type CapturedAnchor,
} from "@/lib/rich-text/comment-anchor"
import { Button } from "@/components/ui/button"

interface SelectionCommentTriggerProps {
  /** Container wrapping the page article body. */
  containerRef: RefObject<HTMLElement | null>
  /** Live TipTap editor (when collab is mounted); null in static HTML fallback. */
  editorRef: RefObject<Editor | null>
  /** Only active when comments are enabled AND the editor is in read-only mode (editable mode uses BubbleToolbar). */
  enabled: boolean
  onComment: (anchor: CapturedAnchor) => void
}

function captureFromDomSelection(
  container: HTMLElement
): CapturedAnchor | null {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null
  const range = sel.getRangeAt(0)
  if (!container.contains(range.commonAncestorContainer)) return null
  const quote = sel.toString().trim().slice(0, MAX_ANCHOR_QUOTE)
  if (!quote) return null

  const fullText = container.textContent ?? ""
  const idx = fullText.indexOf(quote)
  const prefix =
    idx > 0
      ? fullText.slice(Math.max(0, idx - MAX_ANCHOR_CONTEXT), idx)
      : undefined
  const suffix =
    idx >= 0
      ? fullText.slice(
          idx + quote.length,
          idx + quote.length + MAX_ANCHOR_CONTEXT
        )
      : undefined
  return { quote, prefix, suffix }
}

/**
 * Floating "Comment" trigger for read-only selections (`VIEWER` or `EDITOR` in reading mode).
 * Anchors externally without requiring write permission on Yjs.
 */
export function SelectionCommentTrigger({
  containerRef,
  editorRef,
  enabled,
  onComment,
}: SelectionCommentTriggerProps) {
  const t = useTranslations("know.comments")
  const [floating, setFloating] = useState<{
    top: number
    left: number
    anchor: CapturedAnchor
  } | null>(null)

  useEffect(() => {
    if (!enabled) return

    const update = () => {
      const container = containerRef.current
      if (!container) return
      const sel = window.getSelection()
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        setFloating(null)
        return
      }
      const range = sel.getRangeAt(0)
      if (!container.contains(range.commonAncestorContainer)) {
        setFloating(null)
        return
      }
      const text = sel.toString().trim()
      if (!text) {
        setFloating(null)
        return
      }

      const editor = editorRef.current
      const anchor =
        (editor && !editor.isDestroyed
          ? captureAnchorFromEditor(editor)
          : null) ?? captureFromDomSelection(container)
      if (!anchor) {
        setFloating(null)
        return
      }

      const rect = range.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) {
        setFloating(null)
        return
      }

      setFloating({
        top: Math.max(8, rect.top - 42),
        left: Math.min(
          window.innerWidth - 140,
          Math.max(12, rect.left + rect.width / 2 - 54)
        ),
        anchor,
      })
    }

    const onMouseUp = () => setTimeout(update, 10)
    const onKeyUp = () => setTimeout(update, 10)
    const onScroll = () => setFloating(null)

    document.addEventListener("mouseup", onMouseUp)
    document.addEventListener("keyup", onKeyUp)
    window.addEventListener("scroll", onScroll, true)
    return () => {
      document.removeEventListener("mouseup", onMouseUp)
      document.removeEventListener("keyup", onKeyUp)
      window.removeEventListener("scroll", onScroll, true)
    }
  }, [enabled, containerRef, editorRef])

  if (!enabled || !floating) return null

  return (
    <div
      style={{ top: floating.top, left: floating.left }}
      className="fixed z-40 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
    >
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="h-7 gap-1.5 px-2.5 text-xs font-medium"
        onMouseDown={(e) => {
          e.preventDefault()
          const captured = floating.anchor
          setFloating(null)
          window.getSelection()?.removeAllRanges()
          onComment(captured)
        }}
      >
        <MessageSquarePlusIcon className="size-3.5" />
        <span>{t("commentSelection")}</span>
      </Button>
    </div>
  )
}
