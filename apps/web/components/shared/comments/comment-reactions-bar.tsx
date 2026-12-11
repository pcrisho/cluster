"use client"

import { useState } from "react"
import { SmilePlusIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import {
  COMMENT_REACTION_EMOJIS,
  type CommentReactionItem,
} from "@/components/shared/comments/types"
import { BubbleReactions } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

interface CommentReactionsBarProps {
  reactions: CommentReactionItem[]
  canReact: boolean
  onToggle: (emoji: string) => void
}

export function CommentReactionsBar({
  reactions,
  canReact,
  onToggle,
}: CommentReactionsBarProps) {
  const t = useTranslations("shared.comments")
  const [open, setOpen] = useState(false)

  if (reactions.length === 0 && !canReact) return null

  return (
    <BubbleReactions>
      {reactions.map((r) => {
        const names = r.users
          .map((u) => `${u.firstName} ${u.lastName}`.trim())
          .join(", ")
        return (
          <Tooltip key={r.emoji}>
            <TooltipTrigger asChild>
              <button
                type="button"
                disabled={!canReact}
                onClick={() => canReact && onToggle(r.emoji)}
                aria-pressed={r.reactedByMe}
                aria-label={t("reactionLabel", {
                  emoji: r.emoji,
                  count: r.count,
                })}
                className={cn(
                  "inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs transition-colors",
                  r.reactedByMe
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : "border-border bg-background text-foreground hover:bg-muted",
                  !canReact && "cursor-default opacity-80"
                )}
              >
                <span aria-hidden="true">{r.emoji}</span>
                <span className="tabular-nums">{r.count}</span>
              </button>
            </TooltipTrigger>
            {names && <TooltipContent>{names}</TooltipContent>}
          </Tooltip>
        )
      })}

      {canReact && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("addReaction")}
              className="size-6 rounded-full text-muted-foreground hover:text-foreground"
            >
              <SmilePlusIcon className="size-3.5" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-fit p-1.5">
            <div className="flex items-center gap-0.5">
              {COMMENT_REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    setOpen(false)
                    onToggle(emoji)
                  }}
                  aria-label={emoji}
                  className="flex size-7 items-center justify-center rounded-md text-base transition-colors hover:bg-muted"
                >
                  {emoji}
                </button>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      )}
    </BubbleReactions>
  )
}
