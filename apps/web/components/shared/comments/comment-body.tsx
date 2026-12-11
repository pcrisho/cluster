"use client"

import { parseCommentBody } from "@/lib/rich-text/comment-anchor"
import { cn } from "@/lib/utils"

interface CommentBodyProps {
  body: string
  className?: string
}

/** Safely renders plain-text comment content and `@[Name](uuid)` mention chips (never HTML). */
export function CommentBody({ body, className }: CommentBodyProps) {
  const segments = parseCommentBody(body)
  return (
    <p className={cn("break-words whitespace-pre-wrap", className)}>
      {segments.map((seg, i) =>
        seg.type === "mention" ? (
          <span
            key={`${seg.userId}-${i}`}
            className="inline-block rounded bg-primary/10 px-1 py-0.5 font-medium text-primary"
          >
            @{seg.name}
          </span>
        ) : (
          <span key={i}>{seg.value}</span>
        )
      )}
    </p>
  )
}
