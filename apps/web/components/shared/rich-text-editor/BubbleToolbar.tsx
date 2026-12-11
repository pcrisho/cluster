"use client"

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react"
import { isTextSelection } from "@tiptap/core"
import { useEditorState, type Editor } from "@tiptap/react"
import { BubbleMenu, type BubbleMenuProps } from "@tiptap/react/menus"
import {
  BoldIcon,
  CheckIcon,
  ChevronDownIcon,
  CodeIcon,
  ExternalLinkIcon,
  HighlighterIcon,
  ItalicIcon,
  Link2Icon,
  MessageSquarePlusIcon,
  StrikethroughIcon,
  UnderlineIcon,
  UnlinkIcon,
  XIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"
import {
  EDITOR_TONES,
  isEditorTone,
  type EditorTone,
} from "@cluster/editor-schema"

import { BLOCK_ICONS } from "@/components/shared/rich-text-editor/block-icons"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Separator } from "@/components/ui/separator"
import {
  BLOCK_KINDS,
  getActiveBlockKind,
  normalizeLinkUrl,
  turnBlockInto,
} from "@/lib/rich-text/block-types"
import { cn } from "@/lib/utils"

// Module-level: BubbleMenu sends an options update whenever this identity changes.
const BUBBLE_OPTIONS: BubbleMenuProps["options"] = { placement: "top" }

const HIGHLIGHT_SWATCH_CLASS: Record<EditorTone, string> = {
  neutral: "bg-neutral-subtle border-neutral-border",
  info: "bg-info-subtle border-info-border",
  success: "bg-success-subtle border-success-border",
  warning: "bg-warning-subtle border-warning-border",
  danger: "bg-danger-subtle border-danger-border",
}

export function BubbleToolbar({
  editor,
  onCommentSelection,
}: {
  editor: Editor
  onCommentSelection?: () => void
}) {
  const t = useTranslations("editor")
  const tc = useTranslations("know.comments")
  const bubbleRef = useRef<HTMLDivElement | null>(null)
  const [bubbleEl, setBubbleEl] = useState<HTMLDivElement | null>(null)
  const [linkMode, setLinkMode] = useState(false)
  const [linkUrl, setLinkUrl] = useState("")
  const [linkError, setLinkError] = useState(false)
  const [highlightOpen, setHighlightOpen] = useState(false)
  const [turnIntoOpen, setTurnIntoOpen] = useState(false)
  const linkInputRef = useRef<HTMLInputElement>(null)
  const linkModeRef = useRef(false)
  const overlayOpenRef = useRef(false)

  useEffect(() => {
    linkModeRef.current = linkMode
    overlayOpenRef.current = linkMode || highlightOpen || turnIntoOpen
  }, [linkMode, highlightOpen, turnIntoOpen])

  // Leave link edit mode if the user clicks or moves selection back into the editor.
  useEffect(() => {
    const onSelectionUpdate = () => {
      if (!linkModeRef.current) return
      if (document.activeElement === linkInputRef.current) return
      linkModeRef.current = false
      overlayOpenRef.current = false
      setLinkMode(false)
      setLinkError(false)
    }
    editor.on("selectionUpdate", onSelectionUpdate)
    return () => {
      editor.off("selectionUpdate", onSelectionUpdate)
    }
  }, [editor])

  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const highlightAttr = current.getAttributes("highlight").color
      const linkHref = current.getAttributes("link").href
      return {
        block: getActiveBlockKind(current),
        bold: current.isActive("bold"),
        italic: current.isActive("italic"),
        underline: current.isActive("underline"),
        strike: current.isActive("strike"),
        code: current.isActive("code"),
        link: current.isActive("link"),
        linkHref: typeof linkHref === "string" ? linkHref : "",
        highlight: current.isActive("highlight"),
        highlightTone: isEditorTone(highlightAttr) ? highlightAttr : null,
      }
    },
  })

  const openLinkEditor = useCallback(() => {
    const currentHref = editor.getAttributes("link").href
    setLinkUrl(typeof currentHref === "string" ? currentHref : "")
    setLinkError(false)
    overlayOpenRef.current = true
    setLinkMode(true)
    requestAnimationFrame(() => {
      linkInputRef.current?.focus()
      linkInputRef.current?.select()
    })
  }, [editor])

  // Ctrl/⌘+K opens the inline link input on a selection or existing link.
  useEffect(() => {
    const dom = editor.view.dom
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "k"
      ) {
        if (!editor.isEditable || editor.isActive("codeBlock")) return
        if (editor.state.selection.empty && !editor.isActive("link")) return
        event.preventDefault()
        event.stopPropagation()
        if (editor.state.selection.empty && editor.isActive("link")) {
          editor.chain().focus().extendMarkRange("link").run()
        }
        openLinkEditor()
      }
    }
    dom.addEventListener("keydown", onKeyDown)
    return () => dom.removeEventListener("keydown", onKeyDown)
  }, [editor, openLinkEditor])

  const shouldShow = useCallback<NonNullable<BubbleMenuProps["shouldShow"]>>(
    ({ editor: current, element, view, state, from, to }) => {
      if (!current.isEditable || current.isActive("codeBlock")) return false
      if (overlayOpenRef.current) return true
      if (!isTextSelection(state.selection)) return false
      if (state.selection.empty || !state.doc.textBetween(from, to).length) {
        return false
      }
      return view.hasFocus() || element.contains(document.activeElement)
    },
    []
  )

  const closeLinkEditor = () => {
    setLinkMode(false)
    setLinkError(false)
    editor.commands.focus()
  }

  const handleLinkSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!linkUrl.trim()) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run()
      setLinkMode(false)
      setLinkError(false)
      return
    }
    const normalized = normalizeLinkUrl(linkUrl)
    if (!normalized) {
      setLinkError(true)
      return
    }
    editor
      .chain()
      .focus()
      .extendMarkRange("link")
      .setLink({ href: normalized })
      .run()
    setLinkMode(false)
    setLinkError(false)
  }

  const handleUnlink = () => {
    editor.chain().focus().extendMarkRange("link").unsetLink().run()
    setLinkMode(false)
    setLinkError(false)
  }

  const openHref = normalizeLinkUrl(linkUrl || active.linkHref)

  return (
    <BubbleMenu
      ref={bubbleRef}
      editor={editor}
      options={BUBBLE_OPTIONS}
      shouldShow={shouldShow}
      className="flex w-fit items-center gap-0.5 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
    >
      {linkMode ? (
        <form
          onSubmit={handleLinkSubmit}
          className="flex items-center gap-1 px-0.5"
        >
          <input
            ref={linkInputRef}
            type="text"
            inputMode="url"
            value={linkUrl}
            onChange={(e) => {
              setLinkUrl(e.target.value)
              if (linkError) setLinkError(false)
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault()
                closeLinkEditor()
              }
            }}
            placeholder={t("link.placeholder")}
            aria-label={t("link.label")}
            aria-invalid={linkError}
            className={cn(
              "h-6 w-52 rounded-md border bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none",
              linkError && "border-destructive focus-visible:ring-destructive"
            )}
          />
          <FormatButton
            label={t("link.apply")}
            pressed={false}
            type="submit"
            onClick={() => {}}
          >
            <CheckIcon />
          </FormatButton>
          {openHref ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("link.open")}
              title={t("link.open")}
              asChild
            >
              <a href={openHref} target="_blank" rel="noopener noreferrer">
                <ExternalLinkIcon />
              </a>
            </Button>
          ) : null}
          {active.link ? (
            <FormatButton
              label={t("link.remove")}
              pressed={false}
              onClick={handleUnlink}
            >
              <UnlinkIcon />
            </FormatButton>
          ) : null}
          <FormatButton
            label={t("link.cancel")}
            pressed={false}
            onClick={closeLinkEditor}
          >
            <XIcon />
          </FormatButton>
        </form>
      ) : (
        <>
          <DropdownMenu
            modal={false}
            open={turnIntoOpen}
            onOpenChange={(next) => {
              if (next) setBubbleEl(bubbleRef.current)
              overlayOpenRef.current = next || linkMode || highlightOpen
              setTurnIntoOpen(next)
            }}
          >
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                aria-label={t("turnInto")}
                className="h-6 gap-1 px-2 text-xs font-medium"
              >
                <span>{t(`blocks.${active.block}`)}</span>
                <ChevronDownIcon className="size-3 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              container={bubbleEl}
              align="start"
              className="max-h-72 w-44 overflow-y-auto"
            >
              {BLOCK_KINDS.map((kind) => {
                const Icon = BLOCK_ICONS[kind]
                const isCurrent = active.block === kind
                return (
                  <DropdownMenuItem
                    key={kind}
                    onSelect={() => turnBlockInto(editor, kind)}
                    className="gap-2"
                  >
                    <Icon className="size-3.5 text-muted-foreground" />
                    <span className="flex-1">{t(`blocks.${kind}`)}</span>
                    {isCurrent ? (
                      <CheckIcon className="size-3.5 text-primary" />
                    ) : null}
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuContent>
          </DropdownMenu>

          <Separator orientation="vertical" className="mx-0.5 h-5" />

          <FormatButton
            label={t("bold")}
            pressed={active.bold}
            onClick={() => editor.chain().focus().toggleBold().run()}
          >
            <BoldIcon />
          </FormatButton>
          <FormatButton
            label={t("italic")}
            pressed={active.italic}
            onClick={() => editor.chain().focus().toggleItalic().run()}
          >
            <ItalicIcon />
          </FormatButton>
          <FormatButton
            label={t("underline")}
            pressed={active.underline}
            onClick={() => editor.chain().focus().toggleUnderline().run()}
          >
            <UnderlineIcon />
          </FormatButton>
          <FormatButton
            label={t("strike")}
            pressed={active.strike}
            onClick={() => editor.chain().focus().toggleStrike().run()}
          >
            <StrikethroughIcon />
          </FormatButton>
          <FormatButton
            label={t("code")}
            pressed={active.code}
            onClick={() => editor.chain().focus().toggleCode().run()}
          >
            <CodeIcon />
          </FormatButton>

          <Separator orientation="vertical" className="mx-0.5 h-5" />

          <FormatButton
            label={t("link.label")}
            pressed={active.link}
            onClick={openLinkEditor}
          >
            <Link2Icon />
          </FormatButton>

          <Popover
            modal={false}
            open={highlightOpen}
            onOpenChange={(next) => {
              if (next) setBubbleEl(bubbleRef.current)
              overlayOpenRef.current = next || linkMode || turnIntoOpen
              setHighlightOpen(next)
            }}
          >
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("highlight.label")}
                aria-pressed={active.highlight}
                title={t("highlight.label")}
                className={cn(active.highlight && "bg-muted text-foreground")}
              >
                <HighlighterIcon />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              container={bubbleEl}
              align="center"
              className="w-fit p-1.5"
            >
              <div className="flex items-center gap-1">
                {EDITOR_TONES.map((tone) => {
                  const isCurrent =
                    active.highlight && active.highlightTone === tone
                  const label = t(`tones.${tone}`)
                  return (
                    <button
                      key={tone}
                      type="button"
                      aria-label={label}
                      aria-pressed={isCurrent}
                      title={label}
                      onClick={() => {
                        if (isCurrent) {
                          editor.chain().focus().unsetHighlight().run()
                        } else {
                          editor
                            .chain()
                            .focus()
                            .setHighlight({ color: tone })
                            .run()
                        }
                        setHighlightOpen(false)
                      }}
                      className={cn(
                        "flex size-6 items-center justify-center rounded-md border transition-colors",
                        HIGHLIGHT_SWATCH_CLASS[tone],
                        isCurrent && "ring-2 ring-primary ring-offset-1"
                      )}
                    >
                      {isCurrent ? <CheckIcon className="size-3" /> : null}
                    </button>
                  )
                })}
                {active.highlight ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t("highlight.remove")}
                    title={t("highlight.remove")}
                    onClick={() => {
                      editor.chain().focus().unsetHighlight().run()
                      setHighlightOpen(false)
                    }}
                  >
                    <XIcon className="size-3.5" />
                  </Button>
                ) : null}
              </div>
            </PopoverContent>
          </Popover>
          {onCommentSelection ? (
            <>
              <Separator orientation="vertical" className="mx-0.5 h-4" />
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="h-6 gap-1 px-2 text-xs font-medium"
                onClick={onCommentSelection}
              >
                <MessageSquarePlusIcon className="size-3.5" />
                <span>{tc("commentSelection")}</span>
              </Button>
            </>
          ) : null}
        </>
      )}
    </BubbleMenu>
  )
}

function FormatButton({
  label,
  pressed,
  onClick,
  type = "button",
  children,
}: {
  label: string
  pressed: boolean
  onClick: () => void
  type?: "button" | "submit"
  children: ReactNode
}) {
  return (
    <Button
      type={type}
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      className={cn(pressed && "bg-muted text-foreground")}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}
