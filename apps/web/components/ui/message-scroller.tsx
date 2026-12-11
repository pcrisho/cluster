"use client"

import * as React from "react"
import { ArrowDownIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

interface MessageScrollerProps extends React.ComponentProps<"div"> {
  /** Changing this value scrolls to the bottom when the reader is already near the end. */
  stickKey?: string | number
  scrollToBottomLabel?: string
}

/**
 * Scroll container for comment threads: keeps the latest message in view when near the bottom,
 * and shows a floating button to jump to the end when the reader scrolled up.
 */
function MessageScroller({
  stickKey,
  scrollToBottomLabel,
  className,
  children,
  ...props
}: MessageScrollerProps) {
  const viewportRef = React.useRef<HTMLDivElement | null>(null)
  const nearBottomRef = React.useRef(true)
  const [showButton, setShowButton] = React.useState(false)

  const updateScrollState = React.useCallback(() => {
    const el = viewportRef.current
    if (!el) return
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    const near = distance <= 64
    nearBottomRef.current = near
    setShowButton(!near && el.scrollHeight > el.clientHeight + 64)
  }, [])

  const scrollToEnd = React.useCallback(
    (behavior: ScrollBehavior = "smooth") => {
      const el = viewportRef.current
      if (!el) return
      el.scrollTo({ top: el.scrollHeight, behavior })
      nearBottomRef.current = true
      setShowButton(false)
    },
    []
  )

  React.useEffect(() => {
    if (!nearBottomRef.current) return
    const el = viewportRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [stickKey])

  return (
    <div
      data-slot="message-scroller"
      className={cn(
        "relative flex size-full min-h-0 flex-1 flex-col overflow-hidden",
        className
      )}
      {...props}
    >
      <div
        ref={viewportRef}
        data-slot="message-scroller-viewport"
        onScroll={updateScrollState}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        <div
          data-slot="message-scroller-content"
          className="flex min-h-full flex-col gap-4"
        >
          {children}
        </div>
      </div>

      {showButton && (
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          onClick={() => scrollToEnd("smooth")}
          aria-label={scrollToBottomLabel}
          className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full border border-border bg-background text-foreground shadow-md hover:bg-muted"
        >
          <ArrowDownIcon />
        </Button>
      )}
    </div>
  )
}

export { MessageScroller }
