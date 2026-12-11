"use client"

import { useCallback } from "react"
import {
  InfoIcon,
  MessageCircleDashedIcon,
  QuoteIcon,
  XIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"

import {
  knowCommentsApi,
  type CommentFilterStatus,
  type CommentsPolicy,
  type PageCommentThread,
} from "@/lib/know-comments-api"
import type { CapturedAnchor } from "@/lib/rich-text/comment-anchor"
import { useIsBelow } from "@/hooks/use-mobile"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { CommentComposer } from "@/components/shared/comments/comment-composer"
import { CommentThreadList } from "@/components/know/comments/comment-thread-list"
import { CommentThreadView } from "@/components/know/comments/comment-thread-view"

interface PageCommentsPanelProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  pageId: string
  spaceId: string
  threads: PageCommentThread[]
  counts: { open: number; resolved: number }
  policy: CommentsPolicy | null
  filter: CommentFilterStatus
  onFilterChange: (next: CommentFilterStatus) => void
  isLoading: boolean
  activeThreadId: string | null
  onSelectThread: (threadId: string | null) => void
  onHoverThread: (threadId: string | null) => void
  onJumpToAnchor: (threadId: string) => void
  orphanedIds: ReadonlySet<string>
  pendingAnchor: CapturedAnchor | null
  onClearPendingAnchor: () => void
  onCreateThread: (payload: {
    body: string
    mentionUserIds: string[]
    anchor?: CapturedAnchor
  }) => Promise<PageCommentThread | null>
  onCreateReply: (
    threadId: string,
    payload: { body: string; mentionUserIds: string[] }
  ) => Promise<boolean>
  onEditComment: (
    commentId: string,
    payload: { body: string; mentionUserIds: string[] }
  ) => Promise<boolean>
  onResolveThread: (threadId: string, resolved: boolean) => Promise<boolean>
  onDeleteComment: (commentId: string, isRoot: boolean) => Promise<boolean>
  onToggleReaction: (commentId: string, emoji: string) => void
}

export function PageCommentsPanel({
  open,
  onOpenChange,
  pageId,
  spaceId,
  threads,
  counts,
  policy,
  filter,
  onFilterChange,
  isLoading,
  activeThreadId,
  onSelectThread,
  onHoverThread,
  onJumpToAnchor,
  orphanedIds,
  pendingAnchor,
  onClearPendingAnchor,
  onCreateThread,
  onCreateReply,
  onEditComment,
  onResolveThread,
  onDeleteComment,
  onToggleReaction,
}: PageCommentsPanelProps) {
  const t = useTranslations("know.comments")
  const compact = useIsBelow(1024)

  const searchMentionables = useCallback(
    async (query: string) => {
      const res = await knowCommentsApi.mentionables(pageId, query)
      return res.data
    },
    [pageId]
  )

  if (!open) return null

  const canComment = policy?.canComment ?? false
  const readOnlyReason = policy?.readOnlyReason ?? null
  const activeThread = activeThreadId
    ? (threads.find((th) => th.id === activeThreadId) ?? null)
    : null

  const readOnlyMessage =
    readOnlyReason === "SPACE_DISABLED"
      ? t("readOnlySpace")
      : readOnlyReason === "PAGE_DISABLED"
        ? t("readOnlyPage")
        : readOnlyReason === "PAGE_ARCHIVED"
          ? t("readOnlyArchived")
          : null

  const panelBody = (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="text-sm font-semibold text-foreground">{t("title")}</h2>
        {!compact && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t("closePanel")}
            onClick={() => onOpenChange(false)}
          >
            <XIcon className="size-4" />
          </Button>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
        {readOnlyMessage && (
          <Alert variant="info">
            <InfoIcon className="size-4" />
            <AlertDescription>{readOnlyMessage}</AlertDescription>
          </Alert>
        )}

        {activeThread ? (
          <CommentThreadView
            pageId={pageId}
            spaceId={spaceId}
            thread={activeThread}
            canComment={canComment}
            isOrphaned={Boolean(
              activeThread.anchor && orphanedIds.has(activeThread.id)
            )}
            onBack={() => onSelectThread(null)}
            onJumpToAnchor={onJumpToAnchor}
            onReply={onCreateReply}
            onEdit={onEditComment}
            onResolve={onResolveThread}
            onDelete={onDeleteComment}
            onToggleReaction={onToggleReaction}
          />
        ) : (
          <>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={0}
              value={filter}
              onValueChange={(val) => {
                if (val === "open" || val === "resolved" || val === "all") {
                  onFilterChange(val)
                }
              }}
              aria-label={t("filterLabel")}
              className="w-full"
            >
              <ToggleGroupItem value="open" className="flex-1 text-xs">
                {t("filterOpen")}
                {counts.open > 0 && (
                  <span className="ml-1 text-muted-foreground tabular-nums">
                    {counts.open}
                  </span>
                )}
              </ToggleGroupItem>
              <ToggleGroupItem value="resolved" className="flex-1 text-xs">
                {t("filterResolved")}
                {counts.resolved > 0 && (
                  <span className="ml-1 text-muted-foreground tabular-nums">
                    {counts.resolved}
                  </span>
                )}
              </ToggleGroupItem>
              <ToggleGroupItem value="all" className="flex-1 text-xs">
                {t("filterAll")}
              </ToggleGroupItem>
            </ToggleGroup>

            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pr-0.5">
              {isLoading ? (
                <div className="flex flex-col gap-2">
                  <Skeleton className="h-24 w-full rounded-xl" />
                  <Skeleton className="h-24 w-full rounded-xl" />
                </div>
              ) : threads.length === 0 ? (
                <Empty className="my-auto py-8">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <MessageCircleDashedIcon />
                    </EmptyMedia>
                    <EmptyTitle>
                      {filter === "resolved"
                        ? t("emptyResolvedTitle")
                        : filter === "all"
                          ? t("emptyAllTitle")
                          : t("emptyOpenTitle")}
                    </EmptyTitle>
                    <EmptyDescription>
                      {filter === "resolved"
                        ? t("emptyResolvedBody")
                        : !canComment
                          ? t("emptyOpenReadOnly")
                          : filter === "all"
                            ? t("emptyAllBody")
                            : t("emptyOpenBody")}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <CommentThreadList
                  threads={threads}
                  activeThreadId={activeThreadId}
                  orphanedIds={orphanedIds}
                  onSelect={(thread) => {
                    onSelectThread(thread.id)
                    if (thread.anchor && !orphanedIds.has(thread.id)) {
                      onJumpToAnchor(thread.id)
                    }
                  }}
                  onHover={onHoverThread}
                />
              )}
            </div>

            {canComment && (
              <div className="flex flex-col gap-2 border-t pt-3">
                {pendingAnchor && (
                  <div className="flex items-start justify-between gap-2 rounded-lg border bg-muted/40 p-2 text-xs text-muted-foreground">
                    <div className="flex min-w-0 items-start gap-1.5">
                      <QuoteIcon className="mt-0.5 size-3.5 shrink-0 text-warning-text" />
                      <span className="line-clamp-2 italic">
                        {pendingAnchor.quote}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t("cancel")}
                      onClick={onClearPendingAnchor}
                    >
                      <XIcon className="size-3.5" />
                    </Button>
                  </div>
                )}

                <CommentComposer
                  searchMentionables={searchMentionables}
                  autoFocus={pendingAnchor !== null}
                  onSubmit={async (payload) => {
                    const created = await onCreateThread({
                      ...payload,
                      ...(pendingAnchor ? { anchor: pendingAnchor } : {}),
                    })
                    if (created) {
                      onClearPendingAnchor()
                      onSelectThread(created.id)
                      return true
                    }
                    return false
                  }}
                />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )

  if (compact) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="flex h-full w-full flex-col gap-0 p-0 sm:max-w-md"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>{t("title")}</SheetTitle>
            <SheetDescription>{t("emptyOpenBody")}</SheetDescription>
          </SheetHeader>
          {panelBody}
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <aside
      aria-label={t("title")}
      className="sticky top-(--header-height) h-[calc(100svh-var(--header-height))] w-88 shrink-0 border-l bg-background"
    >
      {panelBody}
    </aside>
  )
}
