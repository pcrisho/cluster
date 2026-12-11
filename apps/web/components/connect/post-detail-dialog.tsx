"use client"

import { useState, useCallback } from "react"
import { HeartIcon, MessageSquareIcon } from "lucide-react"
import Image from "next/image"
import { toast } from "sonner"
import { useTranslations } from "next-intl"

import { connectApi, type Liker, type Post } from "@/lib/connect-api"
import { getImageUrl } from "@/lib/images"
import { useDates } from "@/lib/i18n/use-dates"
import { cn } from "@/lib/utils"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Separator } from "@/components/ui/separator"
import { PostAudienceBadge } from "@/components/connect/post-audience-badge"
import { PostBody } from "@/components/connect/post-body"
import { PostComments } from "@/components/connect/comments/post-comments"

interface PostDetailDialogProps {
  post: Post
  open?: boolean
  onOpenChange?: (open: boolean) => void
  focusCommentId?: string | null
  onLikeToggled?: (
    postId: string,
    liked: boolean,
    likesCount: number,
    recentLikers: Liker[]
  ) => void
  onCommentCountChanged?: (postId: string, count: number) => void
  onCommentsEnabledChanged?: (postId: string, enabled: boolean) => void
  children?: React.ReactNode
}

export function PostDetailDialog({
  post,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  focusCommentId,
  onLikeToggled,
  onCommentCountChanged,
  onCommentsEnabledChanged,
  children,
}: PostDetailDialogProps) {
  const t = useTranslations("connect.post")
  const dates = useDates()

  const [internalOpen, setInternalOpen] = useState(false)
  const isControlled = controlledOpen !== undefined
  const open = isControlled ? controlledOpen : internalOpen
  const setOpen = controlledOnOpenChange ?? setInternalOpen

  const [liked, setLiked] = useState(post.likedByMe)
  const [likesCount, setLikesCount] = useState(post._count.likes)
  const [commentsCount, setCommentsCount] = useState(post._count.comments)
  const [commentsEnabled, setCommentsEnabled] = useState(post.commentsEnabled)
  const [activeImageIndex, setActiveImageIndex] = useState(0)

  const [seenLikes, setSeenLikes] = useState(post._count.likes)
  if (post._count.likes !== seenLikes) {
    setSeenLikes(post._count.likes)
    setLikesCount(post._count.likes)
  }
  const [seenLiked, setSeenLiked] = useState(post.likedByMe)
  if (post.likedByMe !== seenLiked) {
    setSeenLiked(post.likedByMe)
    setLiked(post.likedByMe)
  }
  const [seenComments, setSeenComments] = useState(post._count.comments)
  if (post._count.comments !== seenComments) {
    setSeenComments(post._count.comments)
    setCommentsCount(post._count.comments)
  }
  const [seenEnabled, setSeenEnabled] = useState(post.commentsEnabled)
  if (post.commentsEnabled !== seenEnabled) {
    setSeenEnabled(post.commentsEnabled)
    setCommentsEnabled(post.commentsEnabled)
  }

  const hasImages = post.images && post.images.length > 0

  const handleLikeToggle = useCallback(async () => {
    const previousLiked = liked
    const previousCount = likesCount

    setLiked(!liked)
    setLikesCount(liked ? likesCount - 1 : likesCount + 1)

    try {
      const result = await connectApi.toggleLike(post.id)
      setLiked(result.data.liked)
      setLikesCount(result.data.likesCount)
      onLikeToggled?.(
        post.id,
        result.data.liked,
        result.data.likesCount,
        result.data.recentLikers
      )
    } catch {
      setLiked(previousLiked)
      setLikesCount(previousCount)
      toast.error(t("likeFailed"))
    }
  }, [liked, likesCount, post.id, onLikeToggled, t])

  const handleCountChange = useCallback(
    (pid: string, count: number) => {
      setCommentsCount(count)
      onCommentCountChanged?.(pid, count)
    },
    [onCommentCountChanged]
  )

  const handleEnabledChange = useCallback(
    (pid: string, enabled: boolean) => {
      setCommentsEnabled(enabled)
      onCommentsEnabledChanged?.(pid, enabled)
    },
    [onCommentsEnabledChanged]
  )

  // Uncontrolled feed trigger: posts without images stay inline unless opened explicitly (e.g. deep-link).
  if (!isControlled && !hasImages) {
    return <>{children}</>
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {children && <DialogTrigger asChild>{children}</DialogTrigger>}
      <DialogContent
        className={cn(
          "flex h-[90dvh] max-h-[800px] w-full flex-col gap-0 overflow-hidden border p-0 shadow-xl duration-200",
          hasImages
            ? "md:h-[78dvh] md:max-w-4xl md:flex-row lg:max-w-5xl"
            : "sm:max-w-xl"
        )}
      >
        <DialogTitle className="sr-only">{t("detailsTitle")}</DialogTitle>
        <DialogDescription className="sr-only">
          {t("detailsDescription")}
        </DialogDescription>

        {/* Image Gallery (when the post has images) */}
        {hasImages && (
          <div className="relative flex h-[40vh] w-full shrink-0 flex-col items-center justify-center overflow-hidden bg-muted/60 select-none md:h-full md:flex-1">
            <div
              className="pointer-events-none absolute inset-0 scale-105 bg-cover bg-center opacity-20 blur-2xl filter select-none"
              style={{
                backgroundImage: `url(${getImageUrl(post.images[activeImageIndex])})`,
              }}
            />
            <div className="relative z-10 flex w-full flex-1 items-center justify-center p-6">
              {post.images[activeImageIndex] && (
                <Image
                  src={getImageUrl(post.images[activeImageIndex]) ?? ""}
                  alt={t("image", {
                    title: post.title ?? t("imageFallback"),
                    index: activeImageIndex + 1,
                  })}
                  fill
                  unoptimized
                  className="rounded-md object-contain shadow-lg"
                  sizes="(max-width: 768px) 100vw, 50vw"
                />
              )}
            </div>
            {post.images.length > 1 && (
              <div className="z-10 flex w-full shrink-0 justify-center gap-2 overflow-x-auto border-t bg-background/70 p-3 backdrop-blur-md">
                {post.images.map((url, i) => (
                  <Button
                    key={url}
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => setActiveImageIndex(i)}
                    className={cn(
                      "size-12 shrink-0 overflow-hidden rounded-lg border-2 p-0 transition-all duration-200",
                      activeImageIndex === i
                        ? "scale-105 border-primary opacity-100"
                        : "border-transparent opacity-60 hover:opacity-100"
                    )}
                  >
                    <Image
                      src={getImageUrl(url) ?? ""}
                      alt={t("thumbnail", { index: i + 1 })}
                      width={48}
                      height={48}
                      unoptimized
                      className="size-full rounded-md object-cover"
                    />
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Post Header + Body + Unified Comments Panel */}
        <div
          className={cn(
            "flex min-h-0 flex-1 flex-col bg-background",
            hasImages && "border-t md:w-[400px] md:flex-none md:border-t-0 md:border-l lg:w-[440px]"
          )}
        >
          {/* Header */}
          <div className="flex shrink-0 items-center gap-3 border-b p-4 pr-12">
            <Avatar className="size-8 shrink-0">
              {post.author.avatarUrl && (
                <AvatarImage
                  src={getImageUrl(post.author.avatarUrl) || undefined}
                  alt={`${post.author.firstName} ${post.author.lastName}`}
                />
              )}
              <AvatarFallback className="text-xs">
                {post.author.firstName[0]}
                {post.author.lastName[0]}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm leading-none font-semibold text-foreground">
                {post.author.firstName} {post.author.lastName}
              </p>
              <p className="mt-1 truncate text-xs text-muted-foreground">
                {dates.relative(post.createdAt)}
              </p>
            </div>
          </div>

          {/* Post summary & reactions */}
          <div className="shrink-0 space-y-3 border-b px-4 py-3">
            <div className="max-h-40 overflow-y-auto">
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5 empty:hidden">
                <PostAudienceBadge post={post} />
              </div>
              {post.title && (
                <p className="text-base font-semibold text-foreground">
                  {post.title}
                </p>
              )}
              <PostBody body={post.body} className={post.title ? "mt-1.5" : ""} />
            </div>

            <Separator />

            <div className="flex items-center gap-4">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => void handleLikeToggle()}
                aria-label={t("like", { count: likesCount })}
                aria-pressed={liked}
                className={cn(
                  "gap-1.5 px-2",
                  liked ? "text-destructive" : "text-muted-foreground"
                )}
              >
                <HeartIcon
                  className={cn("size-4", liked && "fill-current")}
                />
                <span className="tabular-nums">{likesCount}</span>
              </Button>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground tabular-nums">
                <MessageSquareIcon className="size-4" />
                <span>{commentsCount}</span>
              </span>
            </div>
          </div>

          {/* Unified Comments (mounted only when dialog is open so data is always fresh) */}
          {open && (
            <PostComments
              postId={post.id}
              commentsEnabled={commentsEnabled}
              variant="dialog"
              focusCommentId={focusCommentId}
              onCommentCountChanged={handleCountChange}
              onCommentsEnabledChanged={handleEnabledChange}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
