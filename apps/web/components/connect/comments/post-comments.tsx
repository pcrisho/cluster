"use client"

import { useEffect, useRef, useState } from "react"
import { InfoIcon, MessageCircleDashedIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { Alert, AlertDescription } from "@/components/ui/alert"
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
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { MessageGroup } from "@/components/ui/message"
import { MessageScroller } from "@/components/ui/message-scroller"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { CommentComposer } from "@/components/shared/comments/comment-composer"
import { PostCommentRow } from "@/components/connect/comments/post-comment-item"
import { usePostComments } from "@/components/connect/comments/use-post-comments"
import { cn } from "@/lib/utils"

interface PostCommentsProps {
  postId: string
  commentsEnabled: boolean
  variant: "inline" | "dialog"
  focusCommentId?: string | null
  onCommentCountChanged?: (postId: string, count: number) => void
  onCommentsEnabledChanged?: (postId: string, enabled: boolean) => void
  className?: string
}

export function PostComments({
  postId,
  commentsEnabled: initialCommentsEnabled,
  variant,
  focusCommentId,
  onCommentCountChanged,
  onCommentsEnabledChanged,
  className,
}: PostCommentsProps) {
  const t = useTranslations("connect.post")
  const tc = useTranslations("common")

  const initialLimit = variant === "inline" ? 5 : 20

  const {
    threads,
    isLoading,
    isLoadingEarlier,
    remainingRoots,
    commentsEnabled,
    loadEarlier,
    createComment,
    editComment,
    deleteComment,
    toggleReaction,
    searchMentionables,
  } = usePostComments({
    postId,
    initialLimit,
    initialCommentsEnabled,
    focusCommentId,
    onCommentCountChanged,
    onCommentsEnabledChanged,
  })

  const [editingId, setEditingId] = useState<string | null>(null)
  const [replyingToId, setReplyingToId] = useState<string | null>(null)
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<{
    id: string
    isRoot: boolean
    repliesCount: number
  } | null>(null)

  const containerRef = useRef<HTMLDivElement | null>(null)
  const scrolledFocusRef = useRef<string | null>(null)

  // Scroll to and pulse-highlight deep-linked comment once loaded.
  useEffect(() => {
    if (!focusCommentId || isLoading) return
    if (scrolledFocusRef.current === focusCommentId) return
    const target = containerRef.current?.querySelector<HTMLElement>(
      `[data-comment-id="${focusCommentId}"]`
    )
    if (!target) return
    scrolledFocusRef.current = focusCommentId
    target.scrollIntoView({ behavior: "smooth", block: "center" })
    queueMicrotask(() => setHighlightedId(focusCommentId))
    const timer = setTimeout(() => {
      setHighlightedId((curr) => (curr === focusCommentId ? null : curr))
    }, 2600)
    return () => clearTimeout(timer)
  }, [focusCommentId, isLoading, threads])

  const totalItemsCount = threads.reduce(
    (sum, th) => sum + 1 + th.replies.length,
    0
  )

  const listContent = (
    <>
      {!commentsEnabled && (
        <Alert variant="info">
          <InfoIcon className="size-4" />
          <AlertDescription>{t("commentsDisabledBanner")}</AlertDescription>
        </Alert>
      )}

      {remainingRoots > 0 && (
        <div className="flex justify-start">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={isLoadingEarlier}
            onClick={() => void loadEarlier()}
            className="text-muted-foreground hover:text-foreground"
          >
            {isLoadingEarlier && <Spinner className="size-3.5" />}
            <span>{t("loadEarlier", { count: remainingRoots })}</span>
          </Button>
        </div>
      )}

      {isLoading ? (
        <div className="flex flex-col gap-3 py-2">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="flex items-start gap-2.5">
              <Skeleton className="size-7 shrink-0 rounded-full" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-10 w-3/4 rounded-xl" />
              </div>
            </div>
          ))}
        </div>
      ) : threads.length === 0 ? (
        <Empty className={cn(variant === "dialog" ? "my-auto py-8" : "py-5")}>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MessageCircleDashedIcon />
            </EmptyMedia>
            <EmptyTitle>{t("noComments")}</EmptyTitle>
            <EmptyDescription>
              {commentsEnabled ? t("beFirst") : t("commentsDisabledEmpty")}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <MessageGroup className={cn(variant === "dialog" && "pr-1")}>
          {threads.map((thread) => (
            <div key={thread.id} className="flex flex-col gap-2">
              <PostCommentRow
                item={thread}
                isRoot
                canComment={commentsEnabled}
                isEditing={editingId === thread.id}
                isHighlighted={highlightedId === thread.id}
                searchMentionables={searchMentionables}
                onStartEdit={() => setEditingId(thread.id)}
                onCancelEdit={() => setEditingId(null)}
                onSaveEdit={async (payload) => {
                  const ok = await editComment(thread.id, payload)
                  if (ok) setEditingId(null)
                  return ok
                }}
                onRequestDelete={() =>
                  setPendingDelete({
                    id: thread.id,
                    isRoot: true,
                    repliesCount: thread.replies.length,
                  })
                }
                onToggleReaction={(emoji) =>
                  void toggleReaction(thread.id, emoji)
                }
                onStartReply={() =>
                  setReplyingToId((curr) =>
                    curr === thread.id ? null : thread.id
                  )
                }
              />

              {(thread.replies.length > 0 || replyingToId === thread.id) && (
                <div className="ml-8 flex flex-col gap-2 border-l border-border/70 pl-3">
                  {thread.replies.map((reply) => (
                    <PostCommentRow
                      key={reply.id}
                      item={reply}
                      isRoot={false}
                      canComment={commentsEnabled}
                      isEditing={editingId === reply.id}
                      isHighlighted={highlightedId === reply.id}
                      searchMentionables={searchMentionables}
                      onStartEdit={() => setEditingId(reply.id)}
                      onCancelEdit={() => setEditingId(null)}
                      onSaveEdit={async (payload) => {
                        const ok = await editComment(reply.id, payload)
                        if (ok) setEditingId(null)
                        return ok
                      }}
                      onRequestDelete={() =>
                        setPendingDelete({
                          id: reply.id,
                          isRoot: false,
                          repliesCount: 0,
                        })
                      }
                      onToggleReaction={(emoji) =>
                        void toggleReaction(reply.id, emoji)
                      }
                    />
                  ))}

                  {commentsEnabled && replyingToId === thread.id && (
                    <CommentComposer
                      searchMentionables={searchMentionables}
                      placeholder={t("replyPlaceholder")}
                      autoFocus
                      onCancel={() => setReplyingToId(null)}
                      onSubmit={async (payload) => {
                        const ok = await createComment({
                          ...payload,
                          parentId: thread.id,
                        })
                        if (ok) setReplyingToId(null)
                        return ok
                      }}
                    />
                  )}
                </div>
              )}
            </div>
          ))}
        </MessageGroup>
      )}
    </>
  )

  const deleteDialog = (
    <AlertDialog
      open={pendingDelete !== null}
      onOpenChange={(open) => {
        if (!open) setPendingDelete(null)
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {pendingDelete?.isRoot && pendingDelete.repliesCount > 0
              ? t("deleteThreadTitle")
              : t("deleteCommentTitle")}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {pendingDelete?.isRoot
              ? t("deleteThreadBody", { replies: pendingDelete.repliesCount })
              : t("deleteCommentBody")}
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
              await deleteComment(target.id, target.isRoot)
            }}
          >
            {t("deleteConfirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )

  if (variant === "dialog") {
    return (
      <div
        ref={containerRef}
        className={cn("flex min-h-0 flex-1 flex-col", className)}
      >
        <MessageScroller
          stickKey={totalItemsCount}
          scrollToBottomLabel={t("scrollToBottom")}
          className="px-4 py-3"
        >
          <div className="flex flex-col gap-3">{listContent}</div>
        </MessageScroller>

        {commentsEnabled && (
          <div className="shrink-0 border-t bg-background p-3">
            <CommentComposer
              searchMentionables={searchMentionables}
              placeholder={t("writeComment")}
              onSubmit={(payload) => createComment(payload)}
            />
          </div>
        )}

        {deleteDialog}
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      className={cn("flex flex-col gap-3 pt-3", className)}
    >
      {listContent}

      {commentsEnabled && (
        <CommentComposer
          searchMentionables={searchMentionables}
          placeholder={t("writeComment")}
          onSubmit={(payload) => createComment(payload)}
        />
      )}

      {deleteDialog}
    </div>
  )
}
