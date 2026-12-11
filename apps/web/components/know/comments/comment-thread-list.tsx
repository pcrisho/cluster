"use client"

import {
  AlertCircleIcon,
  CheckCircle2Icon,
  MessageSquareIcon,
  QuoteIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"

import type { PageCommentThread } from "@/lib/know-comments-api"
import { getImageUrl } from "@/lib/images"
import { useDates } from "@/lib/i18n/use-dates"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { StatusBadge } from "@/components/ui/status-badge"
import { CommentBody } from "@/components/shared/comments/comment-body"
import { cn } from "@/lib/utils"

interface CommentThreadListProps {
  threads: PageCommentThread[]
  activeThreadId: string | null
  orphanedIds: ReadonlySet<string>
  onSelect: (thread: PageCommentThread) => void
  onHover: (threadId: string | null) => void
}

const initials = (first: string, last: string) =>
  `${first[0] ?? ""}${last[0] ?? ""}`.toUpperCase() || "?"

export function CommentThreadList({
  threads,
  activeThreadId,
  orphanedIds,
  onSelect,
  onHover,
}: CommentThreadListProps) {
  const t = useTranslations("know.comments")
  const dates = useDates()

  return (
    <div className="flex flex-col gap-2">
      {threads.map((thread) => {
        const authorName =
          `${thread.author.firstName} ${thread.author.lastName}`.trim()
        const isOrphaned = Boolean(thread.anchor && orphanedIds.has(thread.id))
        const totalReactions = thread.reactions.reduce(
          (sum, r) => sum + r.count,
          0
        )

        return (
          <button
            key={thread.id}
            type="button"
            onClick={() => onSelect(thread)}
            onMouseEnter={() => onHover(thread.id)}
            onMouseLeave={() => onHover(null)}
            className={cn(
              "group flex w-full flex-col gap-2 rounded-xl border bg-card p-3 text-left transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              activeThreadId === thread.id && "border-primary/50 bg-muted/40"
            )}
          >
            {thread.anchor ? (
              <div className="flex flex-col gap-1">
                <div className="flex items-start gap-1.5 border-l-2 border-warning-border pl-2 text-xs text-muted-foreground">
                  <QuoteIcon className="mt-0.5 size-3 shrink-0" />
                  <span className="line-clamp-2 italic">
                    {thread.anchor.quote}
                  </span>
                </div>
                {isOrphaned && (
                  <span className="inline-flex items-center gap-1 text-xs text-warning-text">
                    <AlertCircleIcon className="size-3 shrink-0" />
                    <span>{t("orphanedAnchor")}</span>
                  </span>
                )}
              </div>
            ) : (
              <span className="text-xs font-medium text-muted-foreground">
                {t("generalComment")}
              </span>
            )}

            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Avatar size="sm">
                  <AvatarImage
                    src={getImageUrl(thread.author.avatarUrl) ?? undefined}
                  />
                  <AvatarFallback>
                    {initials(thread.author.firstName, thread.author.lastName)}
                  </AvatarFallback>
                </Avatar>
                <span className="truncate text-xs font-medium text-foreground">
                  {authorName}
                </span>
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">
                {dates.relative(thread.createdAt)}
              </span>
            </div>

            <CommentBody
              body={thread.body}
              className="line-clamp-3 text-sm text-foreground"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-muted-foreground">
              <div className="flex items-center gap-2.5">
                {thread.replies.length > 0 && (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <MessageSquareIcon className="size-3" />
                    {t("repliesCount", { count: thread.replies.length })}
                  </span>
                )}
                {totalReactions > 0 && (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    {thread.reactions.slice(0, 3).map((r) => (
                      <span key={r.emoji} aria-hidden="true">
                        {r.emoji}
                      </span>
                    ))}
                    <span>{totalReactions}</span>
                  </span>
                )}
              </div>

              {thread.resolvedAt && (
                <StatusBadge tone="success" icon={CheckCircle2Icon}>
                  {t("resolvedBadge")}
                </StatusBadge>
              )}
            </div>
          </button>
        )
      })}
    </div>
  )
}
