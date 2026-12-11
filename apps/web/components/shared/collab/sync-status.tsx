"use client"

import { useEffect, useState } from "react"
import { CheckIcon, TriangleAlertIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import type { CollabStatus } from "@/lib/collab/collab-session"
import { describeStatus } from "@/lib/collab/status"
import type { SavingState } from "@/lib/use-entity-autosave"
import { Spinner } from "@/components/ui/spinner"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"

/** The check shows for ~2 s, then fades; mounted fresh each time a save completes. */
function SavedCheck() {
  const [gone, setGone] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => setGone(true), 2000)
    return () => clearTimeout(id)
  }, [])
  return (
    <CheckIcon
      aria-hidden
      className={`size-4 text-success-text transition-opacity duration-500 ${gone ? "opacity-0" : "opacity-100"}`}
    />
  )
}

/** One fixed-size icon for autosave and live connection together; the text lives in the tooltip and a live region. */
export function SyncStatus({
  savingState,
  collabStatus,
  onRetry,
}: {
  savingState: SavingState
  collabStatus?: CollabStatus
  onRetry?: () => void
}) {
  const ts = useTranslations("shared.saving")
  const tc = useTranslations("collab.status")
  const conn = collabStatus ? describeStatus(collabStatus) : null

  let kind: "warn" | "busy" | "saved" | null = null
  let text = ""
  if (conn?.tone === "warn") {
    kind = "warn"
    text = tc(conn.label)
  } else if (savingState === "failed") {
    kind = "warn"
    text = ts("failed")
  } else if (savingState === "saving") {
    kind = "busy"
    text = ts("saving")
  } else if (conn?.label === "connecting") {
    kind = "busy"
    text = tc("connecting")
  } else if (savingState === "saved") {
    kind = "saved"
    text = ts("saved")
  }

  const retry =
    kind === "warn" && savingState === "failed" ? onRetry : undefined
  const icon =
    kind === "warn" ? (
      <TriangleAlertIcon aria-hidden className="size-4 text-warning-text" />
    ) : kind === "busy" ? (
      <Spinner
        aria-hidden
        role="presentation"
        className="text-muted-foreground"
      />
    ) : kind === "saved" ? (
      <SavedCheck />
    ) : null

  return (
    <div className="flex size-7 shrink-0 items-center justify-center">
      <span role="status" aria-live="polite" className="sr-only">
        {text}
      </span>
      {icon && (
        <Tooltip>
          <TooltipTrigger asChild>
            {retry ? (
              <button
                type="button"
                onClick={retry}
                aria-label={ts("retry")}
                className="flex size-7 items-center justify-center rounded-md hover:bg-muted"
              >
                {icon}
              </button>
            ) : (
              <span className="flex size-7 items-center justify-center">
                {icon}
              </span>
            )}
          </TooltipTrigger>
          <TooltipContent>
            {retry ? `${text} · ${ts("retry")}` : text}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  )
}
