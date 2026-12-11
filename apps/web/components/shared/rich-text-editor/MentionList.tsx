"use client"

import { forwardRef, useEffect, useImperativeHandle, useState } from "react"
import { CornerDownLeft, PlusIcon } from "lucide-react"

import { EntityGlyph } from "@/components/shared/entity-glyph"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import type { PageMentionSearchResult } from "@/lib/documents/types"
import { tPlain } from "@/lib/i18n/plain"

export type PageMentionItem =
  | { kind: "page"; page: PageMentionSearchResult }
  | { kind: "create"; title: string }

export interface MentionListRef {
  onKeyDown: (event: { event: KeyboardEvent }) => boolean
}

interface MentionListProps {
  items: PageMentionItem[]
  command: (item: PageMentionItem) => void
}

/**
 * Popup used by `<PageMention />` when the user types `@` or `[[` (or picks `/page` / `/link`).
 * Lists matching pages and, when allowed, an inline "Create page" action at the bottom.
 */
export const MentionList = forwardRef<MentionListRef, MentionListProps>(
  function MentionList({ items, command }, ref) {
    const [selectedIndex, setSelectedIndex] = useState(0)

    useEffect(() => {
      queueMicrotask(() => setSelectedIndex((i) => (i >= items.length ? 0 : i)))
    }, [items])

    useImperativeHandle(ref, () => ({
      onKeyDown: ({ event }) => {
        if (items.length === 0) {
          if (event.key === "Enter") return true
          return false
        }
        if (event.key === "ArrowUp") {
          setSelectedIndex((i) => (i + items.length - 1) % items.length)
          return true
        }
        if (event.key === "ArrowDown") {
          setSelectedIndex((i) => (i + 1) % items.length)
          return true
        }
        if (event.key === "Enter" || event.key === "Tab") {
          const item = items[selectedIndex]
          if (item) command(item)
          return true
        }
        return false
      },
    }))

    if (items.length === 0) {
      return (
        <div className="z-50 w-80 rounded-md border border-border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md">
          <span className="text-muted-foreground">
            {tPlain("editor.noPages")}
          </span>
        </div>
      )
    }

    const hasPages = items.some((it) => it.kind === "page")

    return (
      <div className="z-50 max-h-80 w-80 overflow-y-auto rounded-md border border-border bg-popover text-popover-foreground shadow-md">
        <ul className="flex flex-col p-1">
          {items.map((item, i) => {
            if (item.kind === "create") {
              return (
                <li
                  key={`create:${item.title}`}
                  className={cn(hasPages && "mt-1 border-t border-border pt-1")}
                >
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => command(item)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm",
                      i === selectedIndex
                        ? "bg-accent text-accent-foreground"
                        : "hover:bg-accent/50"
                    )}
                  >
                    <PlusIcon className="size-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {tPlain("editor.createPageOption", { title: item.title })}
                    </span>
                    {i === selectedIndex ? (
                      <CornerDownLeft className="size-3 shrink-0 text-muted-foreground" />
                    ) : null}
                  </button>
                </li>
              )
            }

            const { page } = item
            return (
              <li key={page.id}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => command(item)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm",
                    i === selectedIndex
                      ? "bg-accent text-accent-foreground"
                      : "hover:bg-accent/50"
                  )}
                >
                  <EntityGlyph
                    iconType={page.iconType ?? "LUCIDE"}
                    icon={page.icon ?? "file-text"}
                    emoji={page.emoji ?? null}
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{page.title}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {page.spaceName}
                      {page.archived ? ` · ${tPlain("editor.archived")}` : ""}
                    </p>
                  </div>
                  {i === selectedIndex ? (
                    <CornerDownLeft className="size-3 shrink-0 text-muted-foreground" />
                  ) : null}
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    )
  }
)

export function MentionListSkeleton() {
  return (
    <div className="z-50 w-80 rounded-md border border-border bg-popover p-2 shadow-md">
      <Skeleton className="mb-1 h-6" />
      <Skeleton className="mb-1 h-6" />
      <Skeleton className="h-6" />
    </div>
  )
}
