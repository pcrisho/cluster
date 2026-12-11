"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { ComputePositionConfig } from "@floating-ui/dom"
import { DragHandle } from "@tiptap/extension-drag-handle-react"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { useEditorState, type Editor } from "@tiptap/react"
import { CopyIcon, Repeat2Icon, Trash2Icon } from "lucide-react"
import { useTranslations } from "next-intl"

import { BLOCK_ICONS } from "@/components/shared/rich-text-editor/block-icons"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  clearDraggingBlock,
  markDraggingBlock,
} from "@/lib/rich-text/extensions/drag-feedback-extension"
import {
  BLOCK_KINDS,
  turnBlockInto,
  type BlockKind,
} from "@/lib/rich-text/block-types"

// Module-level on purpose: DragHandle re-registers its plugin whenever this
// object changes identity, so an inline literal would rebuild it every render.
const POSITION: ComputePositionConfig = {
  placement: "left-start",
  strategy: "absolute",
}

const NON_CONVERTIBLE = new Set([
  "image",
  "fileCard",
  "embed",
  "horizontalRule",
  "table",
])
const CLICK_MOVE_TOLERANCE_PX = 4

interface HoveredBlock {
  node: ProseMirrorNode
  pos: number
}

function setDragHandleLocked(editor: Editor, locked: boolean) {
  if (editor.isDestroyed) return
  editor.view.dispatch(editor.state.tr.setMeta("lockDragHandle", locked))
}

export function EditorDragHandle({ editor }: { editor: Editor }) {
  const t = useTranslations("editor")
  const [menuOpen, setMenuOpen] = useState(false)
  const [canTurnInto, setCanTurnInto] = useState(false)
  const hoveredRef = useRef<HoveredBlock | null>(null)
  const targetRef = useRef<HoveredBlock | null>(null)
  const draggingRef = useRef(false)
  const downPosRef = useRef<{ x: number; y: number } | null>(null)

  const editable = useEditorState({
    editor,
    selector: ({ editor: current }) => current.isEditable,
  })

  useEffect(() => {
    setDragHandleLocked(editor, menuOpen)
    return () => {
      if (menuOpen) setDragHandleLocked(editor, false)
    }
  }, [editor, menuOpen])

  const handleNodeChange = useCallback(
    ({ node, pos }: { node: ProseMirrorNode | null; pos: number }) => {
      if (node && pos >= 0) {
        hoveredRef.current = { node, pos }
      } else {
        hoveredRef.current = null
      }
    },
    []
  )

  const handleElementDragStart = useCallback(() => {
    draggingRef.current = true
    setMenuOpen(false)
    const hovered = hoveredRef.current
    if (hovered) {
      markDraggingBlock(
        editor,
        hovered.pos,
        hovered.pos + hovered.node.nodeSize
      )
    }
  }, [editor])

  const handleElementDragEnd = useCallback(() => {
    draggingRef.current = false
    clearDraggingBlock(editor)
  }, [editor])

  const openMenu = () => {
    const current = hoveredRef.current
    if (!current) return
    targetRef.current = current
    setCanTurnInto(!NON_CONVERTIBLE.has(current.node.type.name))
    setMenuOpen(true)
  }

  const handleTurnInto = (kind: BlockKind) => {
    const target = targetRef.current
    if (!target) return
    const liveNode = editor.state.doc.nodeAt(target.pos)
    if (!liveNode) return
    const inside = Math.min(target.pos + 1, editor.state.doc.content.size)
    editor.chain().focus().setTextSelection(inside).run()
    turnBlockInto(editor, kind)
    setMenuOpen(false)
  }

  const handleDuplicate = () => {
    const target = targetRef.current
    if (!target) return
    const liveNode = editor.state.doc.nodeAt(target.pos)
    if (!liveNode) return
    const insertAt = target.pos + liveNode.nodeSize
    editor.chain().focus().insertContentAt(insertAt, liveNode.toJSON()).run()
    setMenuOpen(false)
  }

  const handleDelete = () => {
    const target = targetRef.current
    if (!target) return
    const liveNode = editor.state.doc.nodeAt(target.pos)
    if (!liveNode) return
    editor
      .chain()
      .focus()
      .deleteRange({
        from: target.pos,
        to: target.pos + liveNode.nodeSize,
      })
      .run()
    setMenuOpen(false)
  }

  if (!editable) return null

  return (
    <DragHandle
      editor={editor}
      computePositionConfig={POSITION}
      nested
      onNodeChange={handleNodeChange}
      onElementDragStart={handleElementDragStart}
      onElementDragEnd={handleElementDragEnd}
      className="editor-drag-handle-root"
    >
      <div className="relative">
        <div
          role="button"
          tabIndex={0}
          className="editor-drag-handle"
          aria-label={t("dragBlock")}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title={t("dragBlockHint")}
          onPointerDown={(e) => {
            downPosRef.current = { x: e.clientX, y: e.clientY }
            draggingRef.current = false
          }}
          onClick={(e) => {
            e.preventDefault()
            if (draggingRef.current) {
              draggingRef.current = false
              return
            }
            const down = downPosRef.current
            downPosRef.current = null
            if (down) {
              const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y)
              if (moved > CLICK_MOVE_TOLERANCE_PX) return
            }
            openMenu()
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault()
              openMenu()
            }
          }}
        />
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="left" className="w-44">
            {canTurnInto ? (
              <>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className="gap-2">
                    <Repeat2Icon className="size-3.5 text-muted-foreground" />
                    <span>{t("turnInto")}</span>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="max-h-72 w-44 overflow-y-auto">
                    {BLOCK_KINDS.map((kind) => {
                      const Icon = BLOCK_ICONS[kind]
                      return (
                        <DropdownMenuItem
                          key={kind}
                          onSelect={() => handleTurnInto(kind)}
                          className="gap-2"
                        >
                          <Icon className="size-3.5 text-muted-foreground" />
                          <span>{t(`blocks.${kind}`)}</span>
                        </DropdownMenuItem>
                      )
                    })}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
              </>
            ) : null}
            <DropdownMenuItem onSelect={handleDuplicate} className="gap-2">
              <CopyIcon className="size-3.5 text-muted-foreground" />
              <span>{t("blockMenu.duplicate")}</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={handleDelete}
              variant="destructive"
              className="gap-2"
            >
              <Trash2Icon className="size-3.5" />
              <span>{t("blockMenu.delete")}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </DragHandle>
  )
}
