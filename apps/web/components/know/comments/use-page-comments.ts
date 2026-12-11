"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { io, type Socket } from "socket.io-client"
import { toast } from "sonner"
import { useTranslations } from "next-intl"

import { ApiError, getErrorMessage } from "@/lib/api"
import {
  knowCommentsApi,
  type CommentFilterStatus,
  type CommentsPolicy,
  type PageCommentThread,
} from "@/lib/know-comments-api"
import type { CapturedAnchor } from "@/lib/rich-text/comment-anchor"
import { reconnectWhileSignedIn, socketAuth } from "@/lib/socket-auth"

const SOCKET_URL = process.env.NEXT_PUBLIC_WS_URL || "http://localhost:3001"

const COMMENT_EVENTS = [
  "know:comment:created",
  "know:comment:replied",
  "know:comment:updated",
  "know:comment:resolved",
  "know:comment:deleted",
  "know:comment:reacted",
] as const

export interface UsePageCommentsOptions {
  pageId: string
  enabled: boolean
  initialPolicy?: CommentsPolicy
  onAccessRecheck?: () => void
}

export function usePageComments({
  pageId,
  enabled,
  initialPolicy,
  onAccessRecheck,
}: UsePageCommentsOptions) {
  const t = useTranslations("know.comments")
  const [filter, setFilter] = useState<CommentFilterStatus>("open")
  const [threads, setThreads] = useState<PageCommentThread[]>([])
  const [counts, setCounts] = useState({ open: 0, resolved: 0 })
  const [policy, setPolicy] = useState<CommentsPolicy | null>(
    initialPolicy ?? null
  )
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const filterRef = useRef(filter)
  const recheckRef = useRef(onAccessRecheck)
  useEffect(() => {
    filterRef.current = filter
    recheckRef.current = onAccessRecheck
  }, [filter, onAccessRecheck])

  const fetchThreads = useCallback(
    async (
      targetFilter: CommentFilterStatus = filterRef.current,
      silent = false
    ) => {
      if (!enabled) return
      if (!silent) setIsLoading(true)
      try {
        const res = await knowCommentsApi.list(pageId, targetFilter)
        setThreads(res.data.threads)
        setCounts(res.data.counts)
        setPolicy(res.data.policy)
        setError(null)
      } catch (err) {
        if (err instanceof ApiError && err.code === "KNOW_COMMENTS_DISABLED") {
          setThreads([])
          setCounts({ open: 0, resolved: 0 })
          setPolicy((prev) =>
            prev
              ? {
                  ...prev,
                  featureEnabled: false,
                  canComment: false,
                  readOnlyReason: "FEATURE_DISABLED",
                }
              : null
          )
          return
        }
        setError(err instanceof Error ? getErrorMessage(err) : t("loadFailed"))
      } finally {
        if (!silent) setIsLoading(false)
      }
    },
    [enabled, pageId, t]
  )

  useEffect(() => {
    if (!enabled) return
    let active = true
    queueMicrotask(() => {
      if (active) void fetchThreads(filter)
    })
    return () => {
      active = false
    }
  }, [enabled, pageId, filter, fetchThreads])

  // Realtime room subscription scoped exclusively to `know:page:<pageId>`.
  useEffect(() => {
    if (!enabled) return
    let active = true
    const socket: Socket = io(SOCKET_URL, {
      auth: socketAuth,
      transports: ["websocket", "polling"],
    })
    reconnectWhileSignedIn(socket)

    const join = () => {
      socket.emit("know:page:join", { pageId }, (res: { ok?: boolean }) => {
        if (!active) return
        if (res?.ok) {
          void fetchThreads(filterRef.current, true)
        }
      })
    }

    const onEvent = () => {
      if (!active) return
      void fetchThreads(filterRef.current, true)
    }

    const onRecheck = () => {
      if (!active) return
      recheckRef.current?.()
      join()
    }

    socket.on("connect", join)
    for (const evt of COMMENT_EVENTS) {
      socket.on(evt, onEvent)
    }
    socket.on("know:page:recheck", onRecheck)

    return () => {
      active = false
      socket.emit("know:page:leave", { pageId })
      socket.off("connect", join)
      for (const evt of COMMENT_EVENTS) {
        socket.off(evt, onEvent)
      }
      socket.off("know:page:recheck", onRecheck)
      socket.disconnect()
    }
  }, [enabled, pageId, fetchThreads])

  const createThread = useCallback(
    async (payload: {
      body: string
      mentionUserIds?: string[]
      anchor?: CapturedAnchor
    }) => {
      try {
        const res = await knowCommentsApi.createThread(pageId, payload)
        await fetchThreads(filterRef.current, true)
        return res.data
      } catch (err) {
        toast.error(
          err instanceof Error ? getErrorMessage(err) : t("createFailed")
        )
        return null
      }
    },
    [pageId, fetchThreads, t]
  )

  const createReply = useCallback(
    async (
      threadId: string,
      payload: { body: string; mentionUserIds?: string[] }
    ) => {
      try {
        const res = await knowCommentsApi.createReply(pageId, threadId, payload)
        await fetchThreads(filterRef.current, true)
        return res.data
      } catch (err) {
        toast.error(
          err instanceof Error ? getErrorMessage(err) : t("replyFailed")
        )
        return null
      }
    },
    [pageId, fetchThreads, t]
  )

  const editComment = useCallback(
    async (
      commentId: string,
      payload: { body: string; mentionUserIds?: string[] }
    ) => {
      try {
        const res = await knowCommentsApi.update(pageId, commentId, payload)
        await fetchThreads(filterRef.current, true)
        return res.data
      } catch (err) {
        toast.error(
          err instanceof Error ? getErrorMessage(err) : t("updateFailed")
        )
        return null
      }
    },
    [pageId, fetchThreads, t]
  )

  const resolveThread = useCallback(
    async (threadId: string, resolved: boolean) => {
      try {
        const res = await knowCommentsApi.resolve(pageId, threadId, resolved)
        await fetchThreads(filterRef.current, true)
        return res.data
      } catch (err) {
        toast.error(
          err instanceof Error ? getErrorMessage(err) : t("resolveFailed")
        )
        return null
      }
    },
    [pageId, fetchThreads, t]
  )

  const deleteComment = useCallback(
    async (commentId: string) => {
      try {
        await knowCommentsApi.remove(pageId, commentId)
        await fetchThreads(filterRef.current, true)
        return true
      } catch (err) {
        toast.error(
          err instanceof Error ? getErrorMessage(err) : t("deleteFailed")
        )
        return false
      }
    },
    [pageId, fetchThreads, t]
  )

  const toggleReaction = useCallback(
    async (commentId: string, emoji: string) => {
      try {
        const res = await knowCommentsApi.toggleReaction(
          pageId,
          commentId,
          emoji
        )
        setThreads((prev) =>
          prev.map((thread) => {
            if (thread.id === commentId) {
              return { ...thread, reactions: res.data.reactions }
            }
            if (thread.replies.some((r) => r.id === commentId)) {
              return {
                ...thread,
                replies: thread.replies.map((r) =>
                  r.id === commentId
                    ? { ...r, reactions: res.data.reactions }
                    : r
                ),
              }
            }
            return thread
          })
        )
        return true
      } catch (err) {
        toast.error(
          err instanceof Error ? getErrorMessage(err) : t("reactionFailed")
        )
        return false
      }
    },
    [pageId, t]
  )

  return {
    filter,
    setFilter,
    threads: enabled ? threads : [],
    counts: enabled ? counts : { open: 0, resolved: 0 },
    policy: policy ?? initialPolicy ?? null,
    isLoading,
    error,
    refresh: () => fetchThreads(filterRef.current),
    createThread,
    createReply,
    editComment,
    resolveThread,
    deleteComment,
    toggleReaction,
  }
}
