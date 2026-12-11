"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { useTranslations } from "next-intl"

import { getErrorMessage } from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import {
  connectApi,
  type PostCommentItem,
  type PostCommentReaction,
  type PostCommentThread,
} from "@/lib/connect-api"
import { useFeedRealtimeBus } from "@/components/connect/feed-realtime-context"

interface UsePostCommentsOptions {
  postId: string
  initialLimit: number
  initialCommentsEnabled: boolean
  focusCommentId?: string | null
  onCommentCountChanged?: (postId: string, count: number) => void
  onCommentsEnabledChanged?: (postId: string, enabled: boolean) => void
}

function hydrateReactions(
  reactions: PostCommentReaction[],
  userId: string | undefined
): PostCommentReaction[] {
  return reactions.map((r) => ({
    ...r,
    reactedByMe: Boolean(userId && r.users.some((u) => u.id === userId)),
  }))
}

export function usePostComments({
  postId,
  initialLimit,
  initialCommentsEnabled,
  focusCommentId,
  onCommentCountChanged,
  onCommentsEnabledChanged,
}: UsePostCommentsOptions) {
  const t = useTranslations("connect.post")
  const { user } = useAuth()
  const realtime = useFeedRealtimeBus()

  const [threads, setThreads] = useState<PostCommentThread[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isLoadingEarlier, setIsLoadingEarlier] = useState(false)
  const [remainingRoots, setRemainingRoots] = useState(0)
  const [nextBefore, setNextBefore] = useState<string | null>(null)
  const [commentsEnabled, setCommentsEnabled] = useState(initialCommentsEnabled)
  const [seenPropEnabled, setSeenPropEnabled] = useState(initialCommentsEnabled)

  if (initialCommentsEnabled !== seenPropEnabled) {
    setSeenPropEnabled(initialCommentsEnabled)
    setCommentsEnabled(initialCommentsEnabled)
  }

  useEffect(() => {
    let cancelled = false
    queueMicrotask(() => {
      if (!cancelled) setIsLoading(true)
    })

    connectApi
      .getComments(postId, {
        limit: initialLimit,
        focusCommentId: focusCommentId || undefined,
      })
      .then((res) => {
        if (cancelled) return
        setThreads(res.data)
        setRemainingRoots(res.meta.remainingRoots)
        setNextBefore(res.meta.nextBefore)
        setCommentsEnabled(res.meta.commentsEnabled)
        onCommentCountChanged?.(postId, res.meta.totalComments)
        onCommentsEnabledChanged?.(postId, res.meta.commentsEnabled)
      })
      .catch(() => {
        if (!cancelled) toast.error(t("commentsFailed"))
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [
    postId,
    initialLimit,
    focusCommentId,
    onCommentCountChanged,
    onCommentsEnabledChanged,
    t,
  ])

  useEffect(() => {
    if (!realtime) return
    return realtime.subscribe(postId, (event) => {
      if (event.type === "postUpdated") {
        setCommentsEnabled(event.data.commentsEnabled)
        onCommentsEnabledChanged?.(postId, event.data.commentsEnabled)
        return
      }

      if (event.type === "created") {
        const raw = event.data.comment
        const item: PostCommentItem = {
          ...raw,
          reactions: hydrateReactions(raw.reactions, user?.id),
          canEdit: Boolean(user && raw.authorId === user.id),
          canDelete: Boolean(
            user && (raw.authorId === user.id || user.role === "ADMIN")
          ),
        }
        setThreads((prev) => {
          if (item.parentId === null) {
            if (prev.some((th) => th.id === item.id)) return prev
            return [...prev, { ...item, replies: [] }]
          }
          return prev.map((th) => {
            if (th.id !== item.parentId) return th
            if (th.replies.some((r) => r.id === item.id)) return th
            return { ...th, replies: [...th.replies, item] }
          })
        })
        onCommentCountChanged?.(postId, event.data.commentsCount)
        return
      }

      if (event.type === "updated") {
        const { commentId, parentId, body, editedAt } = event.data
        setThreads((prev) =>
          prev.map((th) => {
            if (parentId === null && th.id === commentId) {
              return { ...th, body, editedAt }
            }
            if (parentId === th.id) {
              return {
                ...th,
                replies: th.replies.map((r) =>
                  r.id === commentId ? { ...r, body, editedAt } : r
                ),
              }
            }
            return th
          })
        )
        return
      }

      if (event.type === "deleted") {
        const { commentId, parentId, commentsCount } = event.data
        setThreads((prev) => {
          if (parentId === null) {
            return prev.filter((th) => th.id !== commentId)
          }
          return prev.map((th) =>
            th.id === parentId
              ? { ...th, replies: th.replies.filter((r) => r.id !== commentId) }
              : th
          )
        })
        onCommentCountChanged?.(postId, commentsCount)
        return
      }

      if (event.type === "reacted") {
        const { commentId, parentId, reactions } = event.data
        const hydrated = hydrateReactions(reactions, user?.id)
        setThreads((prev) =>
          prev.map((th) => {
            if (parentId === null && th.id === commentId) {
              return { ...th, reactions: hydrated }
            }
            if (parentId === th.id) {
              return {
                ...th,
                replies: th.replies.map((r) =>
                  r.id === commentId ? { ...r, reactions: hydrated } : r
                ),
              }
            }
            return th
          })
        )
      }
    })
  }, [
    realtime,
    postId,
    user,
    onCommentCountChanged,
    onCommentsEnabledChanged,
  ])

  const loadEarlier = useCallback(async () => {
    if (!nextBefore || isLoadingEarlier) return
    setIsLoadingEarlier(true)
    try {
      const res = await connectApi.getComments(postId, {
        limit: initialLimit,
        before: nextBefore,
      })
      setThreads((prev) => {
        const existing = new Set(prev.map((th) => th.id))
        const fresh = res.data.filter((th) => !existing.has(th.id))
        return [...fresh, ...prev]
      })
      setRemainingRoots(res.meta.remainingRoots)
      setNextBefore(res.meta.nextBefore)
    } catch {
      toast.error(t("commentsFailed"))
    } finally {
      setIsLoadingEarlier(false)
    }
  }, [nextBefore, isLoadingEarlier, postId, initialLimit, t])

  const createComment = useCallback(
    async (payload: {
      body: string
      parentId?: string
      mentionUserIds: string[]
    }): Promise<boolean> => {
      try {
        const res = await connectApi.createComment(postId, payload)
        const created = res.data
        setThreads((prev) => {
          if (created.parentId === null) {
            if (prev.some((th) => th.id === created.id)) return prev
            const thread: PostCommentThread =
              "replies" in created ? created : { ...created, replies: [] }
            return [...prev, thread]
          }
          return prev.map((th) => {
            if (th.id !== created.parentId) return th
            if (th.replies.some((r) => r.id === created.id)) return th
            return { ...th, replies: [...th.replies, created] }
          })
        })
        onCommentCountChanged?.(postId, res.meta.commentsCount)
        return true
      } catch (err) {
        const msg = getErrorMessage(err)
        toast.error(msg || t("commentFailed"))
        return false
      }
    },
    [postId, onCommentCountChanged, t]
  )

  const editComment = useCallback(
    async (
      commentId: string,
      payload: { body: string; mentionUserIds: string[] }
    ): Promise<boolean> => {
      try {
        const res = await connectApi.updateComment(commentId, payload)
        const updated = res.data
        setThreads((prev) =>
          prev.map((th) => {
            if (th.id === commentId) {
              return { ...th, body: updated.body, editedAt: updated.editedAt }
            }
            return {
              ...th,
              replies: th.replies.map((r) =>
                r.id === commentId
                  ? { ...r, body: updated.body, editedAt: updated.editedAt }
                  : r
              ),
            }
          })
        )
        toast.success(t("commentEdited"))
        return true
      } catch (err) {
        const msg = getErrorMessage(err)
        toast.error(msg || t("commentEditFailed"))
        return false
      }
    },
    [t]
  )

  const deleteComment = useCallback(
    async (commentId: string, isRoot: boolean): Promise<boolean> => {
      try {
        const res = await connectApi.deleteComment(commentId)
        setThreads((prev) => {
          if (isRoot) return prev.filter((th) => th.id !== commentId)
          return prev.map((th) => ({
            ...th,
            replies: th.replies.filter((r) => r.id !== commentId),
          }))
        })
        onCommentCountChanged?.(postId, res.data.commentsCount)
        toast.success(t("commentDeleted"))
        return true
      } catch (err) {
        const msg = getErrorMessage(err)
        toast.error(msg || t("commentDeleteFailed"))
        return false
      }
    },
    [postId, onCommentCountChanged, t]
  )

  const toggleReaction = useCallback(
    async (commentId: string, emoji: string) => {
      try {
        const res = await connectApi.toggleCommentReaction(commentId, emoji)
        const nextReactions = res.data.reactions
        setThreads((prev) =>
          prev.map((th) => {
            if (th.id === commentId) return { ...th, reactions: nextReactions }
            return {
              ...th,
              replies: th.replies.map((r) =>
                r.id === commentId ? { ...r, reactions: nextReactions } : r
              ),
            }
          })
        )
      } catch (err) {
        const msg = getErrorMessage(err)
        toast.error(msg || t("reactionFailed"))
      }
    },
    [t]
  )

  const searchMentionables = useCallback(
    async (query: string) => {
      const res = await connectApi.mentionables(postId, query)
      return res.data
    },
    [postId]
  )

  return {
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
  }
}
