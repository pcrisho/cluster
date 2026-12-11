"use client"

import type { MouseEvent } from "react"
import { useRouter } from "next/navigation"
import { ExternalLinkIcon, LockIcon } from "lucide-react"
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react"

import { EntityGlyph } from "@/components/shared/entity-glyph"
import { tPlain } from "@/lib/i18n/plain"
import { pageTitle } from "@/lib/page-title"
import { useResolvedPageMention } from "@/lib/rich-text/page-mention-store"
import { cn } from "@/lib/utils"

/**
 * Inline chip for a `pageMention` node. Resolves live title/icon/status (from the current space or
 * batched `/know/pages/resolve`) and navigates on direct click (same tab in KNOW, new tab in GROW).
 * When the page is inaccessible/deleted or KNOW is disabled, renders inert so it never leads to 404.
 */
export function PageMentionView({ node, selected, extension }: NodeViewProps) {
  const router = useRouter()
  const enabled = extension.options?.enabled !== false
  const openInNewTab = Boolean(extension.options?.openInNewTab)

  const id = typeof node.attrs.id === "string" ? node.attrs.id : null
  const fallbackSpaceId =
    typeof node.attrs.spaceId === "string" ? node.attrs.spaceId : null
  const fallbackLabel =
    typeof node.attrs.label === "string" ? node.attrs.label : ""
  const fallbackArchived = Boolean(node.attrs.archived)

  // When disabled (e.g. KNOW turned off), pass null so no `/know/pages/resolve` call fires.
  const live = useResolvedPageMention(enabled ? id : null)
  const unavailable = !enabled || live === null
  const spaceId = live?.spaceId ?? fallbackSpaceId
  const title = live ? pageTitle(live.title) : pageTitle(fallbackLabel)
  const archived = live ? live.archived : fallbackArchived
  const href =
    !unavailable && id && spaceId ? `/know/spaces/${spaceId}/${id}` : null

  if (unavailable || !href) {
    return (
      <NodeViewWrapper as="span" className="inline">
        <span
          role="note"
          title={tPlain("editor.pageUnavailable")}
          contentEditable={false}
          data-page-id={id ?? undefined}
          data-page-unavailable="true"
          className={cn(
            "page-mention inline-flex max-w-full cursor-not-allowed items-center gap-1 rounded-sm bg-muted/40 px-1.5 py-0.5 align-baseline text-[0.92em] leading-snug font-medium text-muted-foreground",
            selected && "ring-2 ring-ring/50"
          )}
        >
          <LockIcon className="size-3 shrink-0 text-muted-foreground/80" />
          <span className="truncate">{title}</span>
        </span>
      </NodeViewWrapper>
    )
  }

  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    if (openInNewTab) {
      window.open(href, "_blank", "noopener,noreferrer")
      return
    }
    router.push(href)
  }

  return (
    <NodeViewWrapper as="span" className="inline">
      <a
        href={href}
        target={openInNewTab ? "_blank" : undefined}
        rel={openInNewTab ? "noopener noreferrer" : undefined}
        onClick={handleClick}
        onMouseDown={(e) => {
          // Keep ProseMirror from eating the click as a text-selection drag inside contenteditable.
          e.stopPropagation()
        }}
        contentEditable={false}
        data-page-id={id ?? undefined}
        data-page-archived={archived ? "true" : "false"}
        className={cn(
          "page-mention inline-flex max-w-full cursor-pointer items-center gap-1 rounded-sm bg-muted/70 px-1.5 py-0.5 align-baseline text-[0.92em] leading-snug font-medium text-foreground no-underline transition-colors hover:bg-accent hover:text-accent-foreground",
          selected && "ring-2 ring-ring/50",
          archived &&
            "text-muted-foreground line-through decoration-muted-foreground/60"
        )}
      >
        <EntityGlyph
          iconType={live?.iconType ?? "LUCIDE"}
          icon={live?.icon ?? "file-text"}
          emoji={live?.emoji ?? null}
          className="size-3.5 shrink-0 text-muted-foreground"
        />
        <span className="truncate">{title}</span>
        {archived && (
          <span className="shrink-0 text-xs font-normal text-muted-foreground no-underline">
            ({tPlain("editor.archived")})
          </span>
        )}
        {openInNewTab && (
          <ExternalLinkIcon
            aria-hidden
            className="size-3 shrink-0 text-muted-foreground"
          />
        )}
      </a>
    </NodeViewWrapper>
  )
}
