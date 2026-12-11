"use client"

import { useCallback, type ReactNode } from "react"
import type { Editor } from "@tiptap/react"
import { BubbleMenu, type BubbleMenuProps } from "@tiptap/react/menus"
import {
  ArrowDownToLineIcon,
  ArrowLeftToLineIcon,
  ArrowRightToLineIcon,
  ArrowUpToLineIcon,
  Columns3Icon,
  Rows3Icon,
  TablePropertiesIcon,
  Trash2Icon,
} from "lucide-react"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { cn } from "@/lib/utils"

const TABLE_BUBBLE_OPTIONS: BubbleMenuProps["options"] = {
  placement: "top",
  offset: 8,
}

const shouldShowTableToolbar: NonNullable<BubbleMenuProps["shouldShow"]> = ({
  editor,
  state,
  view,
  element,
}) => {
  if (!editor.isEditable || !editor.isActive("table")) return false
  if (!state.selection.empty) return false
  return view.hasFocus() || element.contains(document.activeElement)
}

export function TableToolbar({ editor }: { editor: Editor }) {
  const t = useTranslations("editor.table")

  const getReferencedVirtualElement = useCallback(() => {
    const { from } = editor.state.selection
    let domNode: Node
    try {
      domNode = editor.view.domAtPos(from).node
    } catch {
      return null
    }
    const el = domNode instanceof Element ? domNode : domNode.parentElement
    const table = el?.closest("table")
    if (!table) return null
    return {
      getBoundingClientRect: () => table.getBoundingClientRect(),
    }
  }, [editor])

  return (
    <BubbleMenu
      editor={editor}
      pluginKey="tableToolbar"
      options={TABLE_BUBBLE_OPTIONS}
      shouldShow={shouldShowTableToolbar}
      getReferencedVirtualElement={getReferencedVirtualElement}
      className="flex w-fit items-center gap-0.5 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
    >
      <TableAction
        label={t("addRowBefore")}
        onClick={() => editor.chain().focus().addRowBefore().run()}
      >
        <ArrowUpToLineIcon />
      </TableAction>
      <TableAction
        label={t("addRowAfter")}
        onClick={() => editor.chain().focus().addRowAfter().run()}
      >
        <ArrowDownToLineIcon />
      </TableAction>
      <TableAction
        label={t("deleteRow")}
        onClick={() => editor.chain().focus().deleteRow().run()}
      >
        <Rows3Icon />
      </TableAction>

      <Separator orientation="vertical" className="mx-0.5 h-5" />

      <TableAction
        label={t("addColumnBefore")}
        onClick={() => editor.chain().focus().addColumnBefore().run()}
      >
        <ArrowLeftToLineIcon />
      </TableAction>
      <TableAction
        label={t("addColumnAfter")}
        onClick={() => editor.chain().focus().addColumnAfter().run()}
      >
        <ArrowRightToLineIcon />
      </TableAction>
      <TableAction
        label={t("deleteColumn")}
        onClick={() => editor.chain().focus().deleteColumn().run()}
      >
        <Columns3Icon />
      </TableAction>

      <Separator orientation="vertical" className="mx-0.5 h-5" />

      <TableAction
        label={t("toggleHeaderRow")}
        onClick={() => editor.chain().focus().toggleHeaderRow().run()}
      >
        <TablePropertiesIcon />
      </TableAction>

      <Separator orientation="vertical" className="mx-0.5 h-5" />

      <TableAction
        label={t("deleteTable")}
        destructive
        onClick={() => editor.chain().focus().deleteTable().run()}
      >
        <Trash2Icon />
      </TableAction>
    </BubbleMenu>
  )
}

function TableAction({
  label,
  destructive = false,
  onClick,
  children,
}: {
  label: string
  destructive?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      title={label}
      className={cn(destructive && "text-destructive hover:text-destructive")}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}
