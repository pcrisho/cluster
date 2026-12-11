"use client"

import { Suspense, useState, useEffect, useCallback, useRef } from "react"
import { useSearchParams } from "next/navigation"
import { toast } from "sonner"
import { useTranslations } from "next-intl"

import { connectApi, type Liker, type Post } from "@/lib/connect-api"
import { useAuth } from "@/lib/auth-context"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { FeedSkeleton } from "@/components/connect/feed-skeleton"
import { PostCard } from "@/components/connect/post-card"
import { PostDetailDialog } from "@/components/connect/post-detail-dialog"
import { FeedEmpty } from "@/components/connect/feed-empty"
import { FeedError } from "@/components/connect/feed-error"
import { FeedLayout } from "@/components/connect/feed-layout"
import { PostComposerCard } from "@/components/connect/post-composer-card"
import { CelebrationsBanner } from "@/components/connect/celebrations-banner"
import { BackToTop } from "@/components/connect/back-to-top"
import { SortDropdown } from "@/components/connect/sort-dropdown"
import {
  FeedRealtimeProvider,
  useCreateFeedRealtimeBus,
} from "@/components/connect/feed-realtime-context"
import {
  useFeedSocket,
  type CommentCreatedEvent,
  type CommentDeletedEvent,
  type CommentReactedEvent,
  type CommentUpdatedEvent,
  type PostUpdatedEvent,
} from "@/hooks/use-feed-socket"

function FeedPageContent() {
  const t = useTranslations("connect.feed")
  const tp = useTranslations("connect.post")
  const { user } = useAuth()
  const searchParams = useSearchParams()
  const realtimeBus = useCreateFeedRealtimeBus()

  const [posts, setPosts] = useState<Post[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(true)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [sort, setSort] = useState<"top" | "recent">("top")
  const [newPostsCount, setNewPostsCount] = useState(0)
  const [focusedInline, setFocusedInline] = useState<{
    postId: string
    commentId: string | null
  } | null>(null)
  const [deepLinkDialog, setDeepLinkDialog] = useState<{
    post: Post
    commentId: string | null
  } | null>(null)

  const sentinelRef = useRef<HTMLDivElement>(null)
  const handledDeepLinkRef = useRef<string | null>(null)

  const targetPostId = searchParams.get("post")
  const targetCommentId = searchParams.get("comment")

  const fetchPosts = useCallback(
    (cursorValue?: string, sortValue?: "top" | "recent") => {
      return connectApi.getFeed(cursorValue, 20, sortValue ?? sort)
    },
    [sort]
  )

  const loadInitialPosts = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    setNewPostsCount(0)

    try {
      const result = await fetchPosts(undefined, sort)
      setPosts(result.data)
      setCursor(result.meta.cursor)
      setHasMore(!!result.meta.cursor)
    } catch {
      setError(t("loadFailed"))
    } finally {
      setIsLoading(false)
    }
  }, [fetchPosts, sort, t])

  useEffect(() => {
    Promise.resolve().then(() => loadInitialPosts())
  }, [loadInitialPosts])

  // Handle notification deep-links `/connect/feed?post=<id>&comment=<id>`.
  useEffect(() => {
    if (isLoading || !targetPostId) return
    const key = `${targetPostId}:${targetCommentId ?? ""}`
    if (handledDeepLinkRef.current === key) return
    handledDeepLinkRef.current = key

    const inFeed = posts.find((p) => p.id === targetPostId)
    if (inFeed) {
      queueMicrotask(() => {
        setFocusedInline({
          postId: targetPostId,
          commentId: targetCommentId,
        })
      })
      return
    }

    let cancelled = false
    connectApi
      .getPost(targetPostId)
      .then((res) => {
        if (!cancelled) {
          setDeepLinkDialog({
            post: res.data,
            commentId: targetCommentId,
          })
        }
      })
      .catch(() => {
        if (!cancelled) toast.error(tp("postNotFound"))
      })
    return () => {
      cancelled = true
    }
  }, [isLoading, targetPostId, targetCommentId, posts, tp])

  const loadMorePosts = useCallback(async () => {
    if (isLoadingMore || !hasMore || !cursor) return
    setIsLoadingMore(true)

    try {
      const result = await fetchPosts(cursor)
      setPosts((prev) => [...prev, ...result.data])
      setCursor(result.meta.cursor)
      setHasMore(!!result.meta.cursor)
    } catch {
      toast.error(t("loadMoreFailed"))
    } finally {
      setIsLoadingMore(false)
    }
  }, [isLoadingMore, hasMore, cursor, fetchPosts, t])

  useEffect(() => {
    if (isLoading || !sentinelRef.current) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasMore && !isLoadingMore) {
          loadMorePosts()
        }
      },
      { threshold: 0.1 }
    )

    observer.observe(sentinelRef.current)
    return () => observer.disconnect()
  }, [isLoading, hasMore, isLoadingMore, loadMorePosts])

  const handlePostCreated = useCallback(() => {
    loadInitialPosts()
  }, [loadInitialPosts])

  const handlePostDeleted = useCallback((postId: string) => {
    setPosts((prev) => prev.filter((p) => p.id !== postId))
  }, [])

  const handleCommentsEnabledChanged = useCallback(
    (postId: string, enabled: boolean) => {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId ? { ...p, commentsEnabled: enabled } : p
        )
      )
      setDeepLinkDialog((prev) =>
        prev && prev.post.id === postId
          ? { ...prev, post: { ...prev.post, commentsEnabled: enabled } }
          : prev
      )
    },
    []
  )

  const handleSortChange = useCallback((newSort: "top" | "recent") => {
    setSort(newSort)
  }, [])

  // WebSocket live updates (single shared socket for the whole feed)
  useFeedSocket({
    onPostCreated: useCallback(
      (data: { authorId: string }) => {
        if (data.authorId === user?.id) return
        setNewPostsCount((n) => n + 1)
      },
      [user?.id]
    ),
    onPostUpdated: useCallback(
      (data: PostUpdatedEvent) => {
        handleCommentsEnabledChanged(data.postId, data.commentsEnabled)
        realtimeBus.dispatch({ type: "postUpdated", data })
      },
      [handleCommentsEnabledChanged, realtimeBus]
    ),
    onPostLiked: useCallback(
      (data: {
        postId: string
        userId: string
        liked: boolean
        likesCount: number
        recentLikers: Liker[]
      }) => {
        setPosts((prev) =>
          prev.map((p) =>
            p.id === data.postId
              ? {
                  ...p,
                  _count: { ...p._count, likes: data.likesCount },
                  recentLikers: data.recentLikers,
                }
              : p
          )
        )
      },
      []
    ),
    onCommentCreated: useCallback(
      (data: CommentCreatedEvent) => {
        setPosts((prev) =>
          prev.map((p) =>
            p.id === data.postId
              ? {
                  ...p,
                  _count: { ...p._count, comments: data.commentsCount },
                }
              : p
          )
        )
        setDeepLinkDialog((prev) =>
          prev && prev.post.id === data.postId
            ? {
                ...prev,
                post: {
                  ...prev.post,
                  _count: { ...prev.post._count, comments: data.commentsCount },
                },
              }
            : prev
        )
        realtimeBus.dispatch({ type: "created", data })
      },
      [realtimeBus]
    ),
    onCommentUpdated: useCallback(
      (data: CommentUpdatedEvent) => {
        realtimeBus.dispatch({ type: "updated", data })
      },
      [realtimeBus]
    ),
    onCommentDeleted: useCallback(
      (data: CommentDeletedEvent) => {
        setPosts((prev) =>
          prev.map((p) =>
            p.id === data.postId
              ? {
                  ...p,
                  _count: { ...p._count, comments: data.commentsCount },
                }
              : p
          )
        )
        setDeepLinkDialog((prev) =>
          prev && prev.post.id === data.postId
            ? {
                ...prev,
                post: {
                  ...prev.post,
                  _count: { ...prev.post._count, comments: data.commentsCount },
                },
              }
            : prev
        )
        realtimeBus.dispatch({ type: "deleted", data })
      },
      [realtimeBus]
    ),
    onCommentReacted: useCallback(
      (data: CommentReactedEvent) => {
        realtimeBus.dispatch({ type: "reacted", data })
      },
      [realtimeBus]
    ),
  })

  return isLoading ? (
    <FeedSkeleton />
  ) : (
    <FeedRealtimeProvider bus={realtimeBus}>
      <FeedLayout>
        <div className="space-y-6">
          <PostComposerCard onPostCreated={handlePostCreated} />
          <CelebrationsBanner />

          {newPostsCount > 0 && (
            <div role="status" aria-live="polite">
              <Button
                variant="secondary"
                size="sm"
                className="w-full"
                onClick={loadInitialPosts}
              >
                {t("newPosts", { count: newPostsCount })}
              </Button>
            </div>
          )}

          <div className="flex justify-end">
            <SortDropdown sort={sort} onSortChange={handleSortChange} />
          </div>

          {error && <FeedError message={error} onRetry={loadInitialPosts} />}

          {!error && posts.length === 0 && <FeedEmpty />}

          {!error && posts.length > 0 && (
            <div className="space-y-4">
              {posts.map((post) => (
                <PostCard
                  key={post.id}
                  post={post}
                  defaultCommentsExpanded={focusedInline?.postId === post.id}
                  focusCommentId={
                    focusedInline?.postId === post.id
                      ? focusedInline.commentId
                      : null
                  }
                  onDeleted={handlePostDeleted}
                  onUpdated={loadInitialPosts}
                  onCommentsEnabledChanged={handleCommentsEnabledChanged}
                />
              ))}

              <div ref={sentinelRef} className="flex justify-center py-4">
                {isLoadingMore && (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Spinner />
                    {t("loadingMore")}
                  </div>
                )}
                {!hasMore && posts.length > 0 && (
                  <p className="text-sm text-muted-foreground">{t("end")}</p>
                )}
              </div>
            </div>
          )}
          <BackToTop />
        </div>

        {deepLinkDialog && (
          <PostDetailDialog
            post={deepLinkDialog.post}
            open
            onOpenChange={(open) => {
              if (!open) setDeepLinkDialog(null)
            }}
            focusCommentId={deepLinkDialog.commentId}
            onCommentsEnabledChanged={handleCommentsEnabledChanged}
          />
        )}
      </FeedLayout>
    </FeedRealtimeProvider>
  )
}

export default function FeedPage() {
  return (
    <Suspense fallback={<FeedSkeleton />}>
      <FeedPageContent />
    </Suspense>
  )
}
