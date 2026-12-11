"use client"

import { useCallback } from "react"
import { toast } from "sonner"
import { useTranslations } from "next-intl"

import { getErrorMessage } from "@/lib/api"
import type { DocumentListItem } from "@/lib/documents/types"
import { pageTitle } from "@/lib/page-title"
import { useSpace } from "@/components/know/space/space-context"

/** Moves a file (shown at once), says where it went and offers Undo; a refusal rolls back with the reason. */
export function useMoveFile() {
  const t = useTranslations("know.content")
  const { moveFile, pages } = useSpace()

  return useCallback(
    async (doc: DocumentListItem, pageId: string | null) => {
      if (doc.pageId === pageId) return
      const from = doc.pageId
      const where = pageId
        ? pageTitle(pages.find((p) => p.id === pageId)?.title ?? "")
        : t("spaceRoot")
      try {
        await moveFile(doc.id, pageId)
        toast.success(t("moved", { name: doc.name, where }), {
          action: {
            label: t("undo"),
            onClick: () =>
              void moveFile(doc.id, from).catch((err) =>
                toast.error(getErrorMessage(err))
              ),
          },
        })
      } catch (err) {
        toast.error(getErrorMessage(err))
      }
    },
    [moveFile, pages, t]
  )
}
