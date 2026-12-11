"use client"

import {
  CornerDownRightIcon,
  MoreHorizontalIcon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react"
import { useTranslations } from "next-intl"

import type { PostCommentItem } from "@/lib/connect-api"
import { useDates } from "@/lib/i18n/use-dates"
import { getImageUrl } from "@/lib/images"
import { cn } from "@/lib/utils"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageHeader,
} from "@/components/ui/message"
import { CommentBody } from "@/components/shared/comments/comment-body"
import { CommentComposer } from "@/components/shared/comments/comment-composer"
import { CommentReactionsBar } from "@/components/shared/comments/comment-reactions-bar"
import type { CommentMentionUser } from "@/components/shared/comments/types"

interface PostCommentRowProps {
  item: PostCommentItem
  isRoot: boolean
  canComment: boolean
  isEditing: boolean
  isHighlighted: boolean
  searchMentionables: (query: string) => Promise<CommentMentionUser[]>
  onStartEdit: () => void
  onCancelEdit: () => void
  onSaveEdit: (payload: {
    body: string
    mentionUserIds: string[]
  }) => Promise<boolean>
  onRequestDelete: () => void
  onToggleReaction: (emoji: string) => void
  onStartReply?: () => void
}

const initials = (first: string, last: string) =>
  `${first[0] ?? ""}${last[0] ?? ""}`.toUpperCase() || "?"

export function PostCommentRow({
  item,
  isRoot,
  canComment,
  isEditing,
  isHighlighted,
  searchMentionables,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onRequestDelete,
  onToggleReaction,
  onStartReply,
}: PostCommentRowProps) {
  const t = useTranslations("connect.post")
  const dates = useDates()

  const authorName = `${item.author.firstName} ${item.author.lastName}`.trim()
  const canShowMenu = (canComment && item.canEdit) || item.canDelete

  return (
    <Message
      align="start"
      data-comment-id={item.id}
      className={cn(
        "rounded-xl transition-colors duration-300",
        isHighlighted && "bg-primary/5 p-1.5 ring-2 ring-primary/40"
      )}
    >
      <MessageAvatar>
        <Avatar size="sm">
          {item.author.avatarUrl && (
            <AvatarImage
              src={getImageUrl(item.author.avatarUrl) ?? undefined}
              alt={authorName}
            />
          )}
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

          {canShowMenu && !isEditing && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t("commentActions")}
                  className="size-6 opacity-70 hover:opacity-100"
                >
                  <MoreHorizontalIcon className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {canComment && item.canEdit && (
                  <DropdownMenuItem onSelect={onStartEdit}>
                    <PencilIcon />
                    <span>{t("edit")}</span>
                  </DropdownMenuItem>
                )}
                {item.canDelete && (
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={onRequestDelete}
                  >
                    <Trash2Icon />
                    <span>{t("delete")}</span>
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </MessageHeader>

        {isEditing ? (
          <CommentComposer
            searchMentionables={searchMentionables}
            initialValue={item.body}
            placeholder={t("editPlaceholder")}
            submitLabel={t("save")}
            autoFocus
            onCancel={onCancelEdit}
            onSubmit={onSaveEdit}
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
                onToggle={onToggleReaction}
              />
              {isRoot && canComment && onStartReply && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={onStartReply}
                  className="h-6 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  <CornerDownRightIcon className="size-3" />
                  <span>{t("reply")}</span>
                </Button>
              )}
            </MessageFooter>
          </>
        )}
      </MessageContent>
    </Message>
  )
}
