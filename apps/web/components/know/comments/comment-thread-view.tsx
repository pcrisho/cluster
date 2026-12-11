"use client"

import { useCallback, useState } from "react"
import {
  AlertCircleIcon,
  ArrowLeftIcon,
  CheckCircle2Icon,
  Link2Icon,
  MoreHorizontalIcon,
  PencilIcon,
  QuoteIcon,
  RotateCcwIcon,
  Trash2Icon,
} from "lucide-react"
import { toast } from "sonner"
import { useTranslations } from "next-intl"

import {
  knowCommentsApi,
  type PageCommentItem,
  type PageCommentThread,
} from "@/lib/know-comments-api"
import { getImageUrl } from "@/lib/images"
import { useDates } from "@/lib/i18n/use-dates"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker"
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageGroup,
  MessageHeader,
} from "@/components/ui/message"
import { MessageScroller } from "@/components/ui/message-scroller"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { CommentBody } from "@/components/shared/comments/comment-body"
import { CommentComposer } from "@/components/shared/comments/comment-composer"
import { CommentReactionsBar } from "@/components/shared/comments/comment-reactions-bar"

interface CommentThreadViewProps {
  pageId: string
  spaceId: string
  thread: PageCommentThread
  canComment: boolean
  isOrphaned: boolean
  onBack: () => void
  onJumpToAnchor: (threadId: string) => void
  onReply: (
    threadId: string,
    payload: { body: string; mentionUserIds: string[] }
  ) => Promise<boolean>
  onEdit: (
    commentId: string,
    payload: { body: string; mentionUserIds: string[] }
  ) => Promise<boolean>
  onResolve: (threadId: string, resolved: boolean) => Promise<boolean>
  onDelete: (commentId: string, isRoot: boolean) => Promise<boolean>
  onToggleReaction: (commentId: string, emoji: string) => void
}

const initials = (first: string, last: string) =>
  `${first[0] ?? ""}${last[0] ?? ""}`.toUpperCase() || "?"

export function CommentThreadView({
  pageId,
  spaceId,
  thread,
  canComment,
  isOrphaned,
  onBack,
  onJumpToAnchor,
  onReply,
  onEdit,
  onResolve,
  onDelete,
  onToggleReaction,
}: CommentThreadViewProps) {
  const t = useTranslations("know.comments")
  const tc = useTranslations("common")
  const dates = useDates()

  const [editingId, setEditingId] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<{
    id: string
    isRoot: boolean
  } | null>(null)
  const [resolving, setResolving] = useState(false)

  const searchMentionables = useCallback(
    async (query: string) => {
      const res = await knowCommentsApi.mentionables(pageId, query)
      return res.data
    },
    [pageId]
  )

  const isResolved = Boolean(thread.resolvedAt)

  const handleCopyLink = async () => {
    try {
      const url = `${window.location.origin}/know/spaces/${spaceId}/${pageId}?comment=${thread.id}`
      await navigator.clipboard.writeText(url)
      toast.success(t("linkCopied"))
    } catch {
      toast.error(t("copyLinkFailed"))
    }
  }

  const handleToggleResolve = async () => {
    if (resolving) return
    setResolving(true)
    try {
      await onResolve(thread.id, !isResolved)
    } finally {
      setResolving(false)
    }
  }

  const renderMessage = (item: PageCommentItem, isRoot: boolean) => {
    const authorName = `${item.author.firstName} ${item.author.lastName}`.trim()
    const canShowMenu = (canComment && item.canEdit) || item.canDelete

    return (
      <Message key={item.id} align="start">
        <MessageAvatar>
          <Avatar size="sm">
            <AvatarImage
              src={getImageUrl(item.author.avatarUrl) ?? undefined}
            />
            <AvatarFallback>
              {initials(item.author.firstName, item.author.lastName)}
            </AvatarFallback>
          </Avatar>
        </MessageAvatar>
        <MessageContent>
          <MessageHeader>
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate font-medium text-foreground">
                {authorName}
              </span>
              <span className="shrink-0">{dates.relative(item.createdAt)}</span>
              {item.editedAt && (
                <span className="shrink-0">· {t("edited")}</span>
              )}
            </div>
            {canShowMenu && editingId !== item.id && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t("moreActions")}
                    className="size-6 opacity-70 hover:opacity-100"
                  >
                    <MoreHorizontalIcon className="size-3.5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {canComment && item.canEdit && (
                    <DropdownMenuItem onSelect={() => setEditingId(item.id)}>
                      <PencilIcon />
                      <span>{t("edit")}</span>
                    </DropdownMenuItem>
                  )}
                  {item.canDelete && (
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => setPendingDelete({ id: item.id, isRoot })}
                    >
                      <Trash2Icon />
                      <span>{t("delete")}</span>
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </MessageHeader>

          {editingId === item.id ? (
            <CommentComposer
              searchMentionables={searchMentionables}
              initialValue={item.body}
              placeholder={t("editPlaceholder")}
              submitLabel={t("save")}
              autoFocus
              onCancel={() => setEditingId(null)}
              onSubmit={async (payload) => {
                const ok = await onEdit(item.id, payload)
                if (ok) setEditingId(null)
                return ok
              }}
            />
          ) : (
            <>
              <Bubble variant="muted">
                <BubbleContent>
                  <CommentBody body={item.body} />
                </BubbleContent>
              </Bubble>
              <MessageFooter>
                <CommentReactionsBar
                  reactions={item.reactions}
                  canReact={canComment}
                  onToggle={(emoji) => onToggleReaction(item.id, emoji)}
                />
              </MessageFooter>
            </>
          )}
        </MessageContent>
      </Message>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center justify-between gap-2 border-b pb-2">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={onBack}
          className="-ml-1.5 gap-1 text-muted-foreground hover:text-foreground"
        >
          <ArrowLeftIcon className="size-3.5" />
          <span>{t("backToList")}</span>
        </Button>

        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("copyLink")}
                onClick={() => void handleCopyLink()}
              >
                <Link2Icon className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("copyLink")}</TooltipContent>
          </Tooltip>

          {canComment && thread.canResolve && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={resolving}
                  aria-label={isResolved ? t("reopen") : t("resolve")}
                  onClick={() => void handleToggleResolve()}
                >
                  {isResolved ? (
                    <RotateCcwIcon className="size-3.5" />
                  ) : (
                    <CheckCircle2Icon className="size-3.5" />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {isResolved ? t("reopen") : t("resolve")}
              </TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      {thread.anchor && (
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => {
              if (isOrphaned) {
                toast.info(t("anchorJumpOrphan"))
              } else {
                onJumpToAnchor(thread.id)
              }
            }}
            className="flex items-start gap-2 rounded-lg border bg-muted/40 p-2.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted"
          >
            <QuoteIcon className="mt-0.5 size-3.5 shrink-0 text-warning-text" />
            <span className="line-clamp-3 italic">{thread.anchor.quote}</span>
          </button>
          {isOrphaned && (
            <Marker>
              <MarkerIcon>
                <AlertCircleIcon className="text-warning-text" />
              </MarkerIcon>
              <MarkerContent className="text-warning-text">
                {t("orphanedAnchor")}
              </MarkerContent>
            </Marker>
          )}
        </div>
      )}

      <MessageScroller
        stickKey={thread.replies.length}
        scrollToBottomLabel={t("scrollToBottom")}
      >
        <MessageGroup className="pr-1">
          {renderMessage(thread, true)}
          {thread.replies.map((reply) => renderMessage(reply, false))}
        </MessageGroup>

        {isResolved && thread.resolvedBy && (
          <Marker variant="separator" className="py-1">
            <MarkerIcon>
              <CheckCircle2Icon className="text-success-text" />
            </MarkerIcon>
            <MarkerContent>
              {t("resolvedBy", {
                name: `${thread.resolvedBy.firstName} ${thread.resolvedBy.lastName}`.trim(),
              })}
            </MarkerContent>
          </Marker>
        )}
      </MessageScroller>

      {canComment && (
        <div className="border-t pt-3">
          <CommentComposer
            searchMentionables={searchMentionables}
            placeholder={t("replyPlaceholder")}
            onSubmit={(payload) => onReply(thread.id, payload)}
          />
        </div>
      )}

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingDelete?.isRoot
                ? t("deleteThreadTitle")
                : t("deleteReplyTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete?.isRoot
                ? t("deleteThreadBody", { replies: thread.replies.length })
                : t("deleteReplyBody")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                if (!pendingDelete) return
                const target = pendingDelete
                setPendingDelete(null)
                const ok = await onDelete(target.id, target.isRoot)
                if (ok && target.isRoot) onBack()
              }}
            >
              {t("deleteConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
