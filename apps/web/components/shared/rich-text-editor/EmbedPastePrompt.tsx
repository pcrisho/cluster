"use client"

import {
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
} from "react"
import { createPortal } from "react-dom"
import { useEditorState, type Editor } from "@tiptap/react"
import { yUndoPluginKey } from "@tiptap/y-tiptap"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import {
  EMBED_PASTE_PRIMARY_ATTR,
  EMBED_PASTE_PROMPT_ATTR,
  convertPastedEmbed,
  embedUiKey,
  setEmbedUi,
} from "@/lib/rich-text/extensions/embed-ui"
import { createSuggestionPopup } from "@/lib/rich-text/suggestion-popup"

/** "Keep as link / Embed" under a supported URL just pasted on an empty line. */
export function EmbedPastePrompt({ editor }: { editor: Editor }) {
  const t = useTranslations("editor.embed")
  const paste = useEditorState({
    editor,
    selector: ({ editor }) => embedUiKey.getState(editor.state)?.paste ?? null,
  })
  const [container] = useState(() => document.createElement("div"))
  const [popup] = useState(createSuggestionPopup)
  const keepBtnRef = useRef<HTMLButtonElement>(null)
  const embedBtnRef = useRef<HTMLButtonElement>(null)
  const pos = paste?.pos ?? null

  useEffect(() => {
    if (pos === null) {
      popup.hide()
      return
    }
    const rect = () => {
      const dom = editor.view.nodeDOM(pos)
      return dom instanceof HTMLElement ? dom.getBoundingClientRect() : null
    }
    popup.show(container, rect)
  }, [editor, popup, container, pos])

  useEffect(() => () => popup.destroy(), [popup])

  if (!paste) return null

  const keepLink = () => {
    editor.view.dispatch(setEmbedUi(editor.state.tr, { paste: null }))
    editor.commands.focus()
  }
  const embed = () => {
    // Collaborative editors undo through Yjs: end its capture so undo restores the link, not the empty line.
    yUndoPluginKey.getState(editor.state)?.undoManager?.stopCapturing()
    const tr = convertPastedEmbed(editor.state)
    if (tr) editor.view.dispatch(tr)
    editor.commands.focus()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault()
      keepLink()
    } else if (event.key === "ArrowLeft") {
      event.preventDefault()
      keepBtnRef.current?.focus()
    } else if (event.key === "ArrowRight") {
      event.preventDefault()
      embedBtnRef.current?.focus()
    }
  }

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget
    if (
      next instanceof Element &&
      (next.closest(`[${EMBED_PASTE_PROMPT_ATTR}]`) ||
        editor.view.dom.contains(next))
    ) {
      return
    }
    editor.view.dispatch(setEmbedUi(editor.state.tr, { paste: null }))
  }

  return createPortal(
    <div
      role="toolbar"
      aria-label={t("pastePrompt")}
      {...{ [EMBED_PASTE_PROMPT_ATTR]: "" }}
      // Keeps mouse clicks from blurring the editor before the click lands; keyboard focus can still enter via Tab/ArrowDown.
      onMouseDown={(e) => e.preventDefault()}
      onKeyDown={handleKeyDown}
      onBlur={handleBlur}
      className="flex items-center gap-1 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
    >
      <Button
        ref={keepBtnRef}
        type="button"
        variant="ghost"
        size="sm"
        onClick={keepLink}
      >
        {t("keepLink")}
      </Button>
      <Button
        ref={embedBtnRef}
        type="button"
        size="sm"
        {...{ [EMBED_PASTE_PRIMARY_ATTR]: "" }}
        onClick={embed}
      >
        {t("insert")}
      </Button>
    </div>,
    container
  )
}
