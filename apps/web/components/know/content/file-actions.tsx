"use client"

import {
  DownloadIcon,
  EyeIcon,
  FolderInputIcon,
  HistoryIcon,
  MoreHorizontalIcon,
  Trash2Icon,
} from "lucide-react"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { documentsApi } from "@/lib/documents/api"
import type { DocumentListItem } from "@/lib/documents/types"

export interface FileActionHandlers {
  onOpen: (doc: DocumentListItem) => void
  onVersions: (doc: DocumentListItem) => void
  onMove: (doc: DocumentListItem) => void
  onDelete: (doc: DocumentListItem) => void
}

/** The `⋯` menu of a file row: open, download, versions; move and delete for those who write. */
export function FileActions({
  doc,
  canWrite,
  handlers,
  triggerClassName,
}: {
  doc: DocumentListItem
  canWrite: boolean
  handlers: FileActionHandlers
  triggerClassName?: string
}) {
  const t = useTranslations("documents")
  const tc = useTranslations("know.content")
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={t("moreActions")}
          className={triggerClassName}
          onClick={(e) => e.stopPropagation()}
        >
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuItem onSelect={() => handlers.onOpen(doc)}>
          <EyeIcon />
          {tc("open")}
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a
            href={documentsApi.downloadUrl(doc.id, doc.currentVersion.id)}
            target="_blank"
            rel="noreferrer"
          >
            <DownloadIcon />
            {tc("download")}
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => handlers.onVersions(doc)}>
          <HistoryIcon />
          {t("viewVersions")}
        </DropdownMenuItem>
        {canWrite && (
          <>
            <DropdownMenuItem onSelect={() => handlers.onMove(doc)}>
              <FolderInputIcon />
              {tc("moveTo")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => handlers.onDelete(doc)}
            >
              <Trash2Icon />
              {t("delete")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
