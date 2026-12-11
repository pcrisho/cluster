"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { mergeAttributes, Node } from "@tiptap/core"
import Placeholder from "@tiptap/extension-placeholder"
import { EditorContent, useEditor, type Editor } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import { ArrowUpIcon, AtSignIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import type { CommentMentionUser } from "@/components/shared/comments/types"
import {
  commentBodyToTiptapDoc,
  tiptapJsonToCommentBody,
} from "@/lib/rich-text/comment-anchor"
import { getImageUrl } from "@/lib/images"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
} from "@/components/ui/input-group"
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"

interface CommentComposerProps {
  /** Fetches mentionable users for the active target (page, post, etc.). */
  searchMentionables?: (query: string) => Promise<CommentMentionUser[]>
  placeholder?: string
  initialValue?: string
  submitLabel?: string
  autoFocus?: boolean
  onCancel?: () => void
  onSubmit: (payload: {
    body: string
    mentionUserIds: string[]
  }) => Promise<boolean>
  className?: string
}

const initials = (first: string, last: string) =>
  `${first[0] ?? ""}${last[0] ?? ""}`.toUpperCase() || "?"

/**
 * Atomic inline mention chip for the shared comment composer.
 * Displays `@Full Name` while editing (matching `CommentBody`) and serializes
 * cleanly to `@[Full Name](uuid)` on submit.
 */
const CommentUserMention = Node.create({
  name: "userMention",
  group: "inline",
  inline: true,
  atom: true,
  selectable: false,

  addAttributes() {
    return {
      id: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-id") ?? "",
        renderHTML: (attrs) => ({ "data-id": String(attrs.id ?? "") }),
      },
      label: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-label") ?? "",
        renderHTML: (attrs) => ({ "data-label": String(attrs.label ?? "") }),
      },
    }
  },

  parseHTML() {
    return [{ tag: "span[data-user-mention]" }]
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(
        {
          "data-user-mention": "",
          class:
            "inline-block rounded bg-primary/10 px-1 py-0.5 font-medium text-primary select-none",
        },
        HTMLAttributes
      ),
      `@${String(node.attrs.label ?? "")}`,
    ]
  },

  renderText({ node }) {
    return `@[${String(node.attrs.label ?? "")}](${String(node.attrs.id ?? "")})`
  },
})

/**
 * Shared chat-style comment composer built with shadcn `InputGroup` and a minimal Tiptap editor,
 * rendering inline `@Full Name` mention chips while typing/editing, with `@` autocomplete
 * delegated via `searchMentionables`, Enter to send and Shift+Enter for newline.
 */
export function CommentComposer({
  searchMentionables,
  placeholder,
  initialValue = "",
  submitLabel,
  autoFocus = false,
  onCancel,
  onSubmit,
  className,
}: CommentComposerProps) {
  const t = useTranslations("shared.comments")
  const effectivePlaceholder = placeholder ?? t("composerPlaceholder")
  const mentionsEnabled = Boolean(searchMentionables)

  const [hasContent, setHasContent] = useState(
    () => initialValue.trim().length > 0
  )
  const [submitting, setSubmitting] = useState(false)
  const [mentionOpen, setMentionOpen] = useState(false)
  const [mentionQuery, setMentionQuery] = useState("")
  const [mentionRange, setMentionRange] = useState<{
    from: number
    to: number
  } | null>(null)
  const [mentionUsers, setMentionUsers] = useState<CommentMentionUser[]>([])
  const [mentionLoading, setMentionLoading] = useState(false)
  const [selectedIndex, setSelectedIndex] = useState(0)

  const composerRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef(searchMentionables)
  const mentionOpenRef = useRef(mentionOpen)
  const mentionLoadingRef = useRef(mentionLoading)
  const mentionUsersRef = useRef(mentionUsers)
  const selectedIndexRef = useRef(selectedIndex)
  const mentionRangeRef = useRef(mentionRange)
  const insertMentionRef = useRef<(person: CommentMentionUser) => void>(
    () => {}
  )
  const handleSubmitRef = useRef<() => Promise<void>>(async () => {})
  const onCancelRef = useRef(onCancel)

  const detectAtTrigger = useCallback((ed: Editor) => {
    if (!searchRef.current) return
    const { selection } = ed.state
    if (!selection.empty) {
      setMentionOpen(false)
      setMentionRange(null)
      return
    }
    const { $from } = selection
    const textBefore = $from.parent.textBetween(
      0,
      $from.parentOffset,
      undefined,
      "\ufffc"
    )
    const match = /(?:^|\s)@([^\s@\ufffc]*)$/.exec(textBefore)
    if (match) {
      const query = match[1]
      const to = selection.from
      const from = to - query.length - 1
      setMentionRange({ from, to })
      setMentionQuery(query)
      setMentionOpen(true)
    } else {
      setMentionOpen(false)
      setMentionRange(null)
    }
  }, [])

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        blockquote: false,
        bold: false,
        bulletList: false,
        code: false,
        codeBlock: false,
        dropcursor: false,
        gapcursor: false,
        heading: false,
        horizontalRule: false,
        italic: false,
        link: false,
        listItem: false,
        listKeymap: false,
        orderedList: false,
        strike: false,
        trailingNode: false,
        underline: false,
      }),
      CommentUserMention,
      Placeholder.configure({
        placeholder: effectivePlaceholder,
      }),
    ],
    [effectivePlaceholder]
  )

  const initialDoc = useMemo(
    () => commentBodyToTiptapDoc(initialValue),
    [initialValue]
  )

  const editor = useEditor({
    extensions,
    content: initialDoc,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        "data-slot": "input-group-control",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": effectivePlaceholder,
        class:
          "max-h-36 min-h-14 w-full overflow-y-auto px-3 pt-2.5 pb-1 text-sm text-foreground break-words [&>p]:my-0 [&>p+p]:mt-1",
      },
      handleKeyDown: (_view, event) => {
        if (event.isComposing) return false

        if (mentionOpenRef.current) {
          if (event.key === "Escape") {
            event.preventDefault()
            setMentionOpen(false)
            return true
          }
          const users = mentionUsersRef.current
          if (users.length > 0) {
            if (event.key === "ArrowDown") {
              event.preventDefault()
              setSelectedIndex((i) => (i + 1) % users.length)
              return true
            }
            if (event.key === "ArrowUp") {
              event.preventDefault()
              setSelectedIndex((i) => (i - 1 + users.length) % users.length)
              return true
            }
            if (event.key === "Enter" || event.key === "Tab") {
              event.preventDefault()
              const target = users[selectedIndexRef.current]
              if (target) insertMentionRef.current(target)
              return true
            }
          } else if (mentionLoadingRef.current && event.key === "Enter") {
            event.preventDefault()
            return true
          }
        }

        if (event.key === "Escape" && onCancelRef.current) {
          event.preventDefault()
          onCancelRef.current()
          return true
        }

        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault()
          void handleSubmitRef.current()
          return true
        }

        return false
      },
    },
    onUpdate: ({ editor: ed }) => {
      const { body } = tiptapJsonToCommentBody(ed.getJSON())
      setHasContent(body.trim().length > 0)
      detectAtTrigger(ed)
    },
    onSelectionUpdate: ({ editor: ed }) => {
      detectAtTrigger(ed)
    },
  })

  const insertMention = useCallback(
    (person: CommentMentionUser) => {
      if (!editor) return
      const fullName = `${person.firstName} ${person.lastName}`.trim()
      const range = mentionRangeRef.current
      const chain = editor.chain().focus()
      if (range) {
        chain.deleteRange(range)
      }
      chain
        .insertContent([
          {
            type: "userMention",
            attrs: { id: person.id, label: fullName },
          },
          { type: "text", text: " " },
        ])
        .run()
      setMentionOpen(false)
      setMentionRange(null)
      setMentionQuery("")
    },
    [editor]
  )

  const handleSubmit = useCallback(async () => {
    if (!editor || submitting) return
    const { body, mentionUserIds } = tiptapJsonToCommentBody(editor.getJSON())
    const trimmed = body.trim()
    if (!trimmed) return
    setSubmitting(true)
    try {
      const ok = await onSubmit({ body: trimmed, mentionUserIds })
      if (ok && !onCancel) {
        editor.commands.clearContent(true)
        setHasContent(false)
        setMentionOpen(false)
        setMentionRange(null)
      }
    } finally {
      setSubmitting(false)
    }
  }, [editor, onCancel, onSubmit, submitting])

  useEffect(() => {
    searchRef.current = searchMentionables
    mentionOpenRef.current = mentionOpen
    mentionLoadingRef.current = mentionLoading
    mentionUsersRef.current = mentionUsers
    selectedIndexRef.current = selectedIndex
    mentionRangeRef.current = mentionRange
    insertMentionRef.current = insertMention
    handleSubmitRef.current = handleSubmit
    onCancelRef.current = onCancel
  })

  useEffect(() => {
    if (autoFocus && editor) {
      editor.commands.focus("end")
    }
  }, [autoFocus, editor])

  useEffect(() => {
    if (!editor) return
    editor.setEditable(!submitting)
  }, [editor, submitting])

  useEffect(() => {
    if (!mentionOpen || !searchRef.current) return
    let cancelled = false
    const timer = setTimeout(() => {
      const fetcher = searchRef.current
      if (!fetcher) return
      setMentionLoading(true)
      fetcher(mentionQuery)
        .then((users) => {
          if (cancelled) return
          setMentionUsers(users)
          setSelectedIndex(0)
        })
        .catch(() => {
          if (!cancelled) setMentionUsers([])
        })
        .finally(() => {
          if (!cancelled) setMentionLoading(false)
        })
    }, 120)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [mentionOpen, mentionQuery])

  const handleMentionButtonClick = () => {
    if (!editor || submitting || !mentionsEnabled) return
    if (mentionOpen) {
      setMentionOpen(false)
      editor.commands.focus()
      return
    }
    const { $from } = editor.state.selection
    const textBefore = $from.parent.textBetween(
      0,
      $from.parentOffset,
      undefined,
      "\ufffc"
    )
    const needsSpace = textBefore.length > 0 && !/\s$/.test(textBefore)
    editor
      .chain()
      .focus()
      .insertContent(needsSpace ? " @" : "@")
      .run()
  }

  const canSend = hasContent && !submitting

  return (
    <div ref={composerRef} className={cn("flex flex-col gap-2", className)}>
      <InputGroup className="rounded-xl bg-muted/40 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
        <EditorContent editor={editor} className="w-full" />
        <InputGroupAddon
          align="block-end"
          className={cn(
            "px-2 pb-2",
            mentionsEnabled ? "justify-between" : "justify-end"
          )}
        >
          {mentionsEnabled && (
            <Popover
              open={mentionOpen}
              onOpenChange={(next) => {
                if (!next) setMentionOpen(false)
              }}
            >
              <PopoverAnchor asChild>
                <InputGroupButton
                  variant="outline"
                  size="icon-xs"
                  disabled={submitting}
                  aria-label={t("mentionTrigger")}
                  aria-expanded={mentionOpen}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleMentionButtonClick}
                  className="size-7 rounded-full bg-background"
                >
                  <AtSignIcon className="size-3.5" />
                </InputGroupButton>
              </PopoverAnchor>
              <PopoverContent
                align="start"
                side="top"
                onOpenAutoFocus={(e) => e.preventDefault()}
                onCloseAutoFocus={(e) => e.preventDefault()}
                onInteractOutside={(e) => {
                  if (
                    composerRef.current?.contains(e.target as globalThis.Node)
                  ) {
                    e.preventDefault()
                  }
                }}
                className="w-64 p-1"
              >
                {mentionLoading ? (
                  <div className="flex items-center justify-center py-4">
                    <Spinner className="size-4" />
                  </div>
                ) : mentionUsers.length === 0 ? (
                  <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                    {t("mentionSearchEmpty")}
                  </p>
                ) : (
                  <ul className="max-h-52 overflow-y-auto">
                    {mentionUsers.map((person, idx) => {
                      const name =
                        `${person.firstName} ${person.lastName}`.trim()
                      return (
                        <li key={person.id}>
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault()
                              insertMention(person)
                            }}
                            className={cn(
                              "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                              idx === selectedIndex
                                ? "bg-accent text-accent-foreground"
                                : "hover:bg-muted"
                            )}
                          >
                            <Avatar size="sm">
                              <AvatarImage
                                src={getImageUrl(person.avatarUrl) ?? undefined}
                              />
                              <AvatarFallback>
                                {initials(person.firstName, person.lastName)}
                              </AvatarFallback>
                            </Avatar>
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-medium text-foreground">
                                {name}
                              </div>
                              <div className="truncate text-muted-foreground">
                                {person.email}
                              </div>
                            </div>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </PopoverContent>
            </Popover>
          )}

          <div className="flex items-center gap-1.5">
            {onCancel && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={submitting}
                onClick={onCancel}
              >
                {t("cancel")}
              </Button>
            )}
            <Button
              type="button"
              size="icon-sm"
              disabled={!canSend}
              aria-busy={submitting}
              aria-label={submitLabel ?? t("send")}
              onClick={() => void handleSubmit()}
              className="size-7 rounded-full"
            >
              {submitting ? (
                <Spinner className="size-3.5" />
              ) : (
                <ArrowUpIcon className="size-4" />
              )}
            </Button>
          </div>
        </InputGroupAddon>
      </InputGroup>
    </div>
  )
}
