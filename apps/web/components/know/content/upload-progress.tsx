"use client"

import { CheckIcon, RotateCwIcon, XIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { StatusBadge } from "@/components/ui/status-badge"
import type { UploadEntry } from "@/lib/documents/upload-queue"

/** One line per file of the current uploads: name, state, and why it failed. */
export function UploadProgress({
  entries,
  onRetry,
  onClear,
}: {
  entries: UploadEntry[]
  onRetry: (id: string) => void
  onClear: () => void
}) {
  const t = useTranslations("know.content")
  if (entries.length === 0) return null
  const done = entries.filter((e) => e.status === "done").length
  const busy = entries.some(
    (e) => e.status === "queued" || e.status === "uploading"
  )

  return (
    <div
      className="flex flex-col gap-2 rounded-xl border bg-card p-3"
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground tabular-nums">
          {t("progress", { done, total: entries.length })}
        </p>
        {!busy && (
          <Button size="xs" variant="ghost" onClick={onClear}>
            <XIcon data-icon="inline-start" />
            {t("clear")}
          </Button>
        )}
      </div>
      <ul className="flex flex-col gap-1.5">
        {entries.map((entry) => (
          <li key={entry.id} className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate">{entry.name}</span>
            {entry.status === "failed" && entry.error && (
              <span className="hidden max-w-[50%] truncate text-xs text-danger-text sm:inline">
                {entry.error}
              </span>
            )}
            <EntryStatus entry={entry} onRetry={onRetry} />
          </li>
        ))}
      </ul>
    </div>
  )
}

function EntryStatus({
  entry,
  onRetry,
}: {
  entry: UploadEntry
  onRetry: (id: string) => void
}) {
  const t = useTranslations("know.content")
  switch (entry.status) {
    case "queued":
      return <StatusBadge tone="neutral">{t("queued")}</StatusBadge>
    case "uploading":
      return (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Spinner className="size-3" />
          {t("uploading")}
        </span>
      )
    case "done":
      return (
        <StatusBadge tone="success" icon={CheckIcon}>
          {t("uploaded")}
        </StatusBadge>
      )
    case "failed":
      return (
        <span className="flex items-center gap-1.5">
          <StatusBadge tone="danger" title={entry.error}>
            {t("failed")}
          </StatusBadge>
          {entry.retryable !== false && (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={t("retry", { name: entry.name })}
              onClick={() => onRetry(entry.id)}
            >
              <RotateCwIcon />
            </Button>
          )}
        </span>
      )
  }
}
