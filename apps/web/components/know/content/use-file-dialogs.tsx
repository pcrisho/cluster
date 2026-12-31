"use client"

import { useState } from "react"
import { toast } from "sonner"
import { useTranslations } from "next-intl"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { DocumentVersionTimeline } from "@/components/shared/documents/DocumentVersionTimeline"
import { useFileViewer } from "@/components/shared/documents/file-viewer-host"
import { useSpace } from "@/components/know/space/space-context"
import { getErrorMessage } from "@/lib/api"
import { documentsApi } from "@/lib/documents/api"
import type { DocumentListItem } from "@/lib/documents/types"
import { canEditSpace } from "@/lib/know-roles"

import type { FileActionHandlers } from "./file-actions"
import { MoveFileDialog } from "./move-file-dialog"
import { useMoveFile } from "./use-move-file"

/**
 * What a file's `⋯` menu opens (viewer, versions, Move to…, delete), shared by "Contents" and the
 * page tree. Render `dialogs` once; `handlers` feed `FileActions`. The viewer is the space's.
 */
export function useFileDialogs() {
  const t = useTranslations("know.content")
  const td = useTranslations("documents")
  const tc = useTranslations("common")
  const { pages, canEdit, canManage, refreshFiles } = useSpace()
  const moveFile = useMoveFile()
  const openViewer = useFileViewer()
  const [versionsOf, setVersionsOf] = useState<{
    id: string
    name: string
    canWrite: boolean
  } | null>(null)
  const [moving, setMoving] = useState<DocumentListItem | null>(null)
  const [deleting, setDeleting] = useState<DocumentListItem | null>(null)

  /** May change this file: page files need effective EDIT on that page, the space's own need MANAGE. */
  const canWrite = (doc: DocumentListItem) => {
    if (!doc.pageId) return canManage
    const page = pages.find((p) => p.id === doc.pageId)
    return page?.myRole ? canEditSpace(page.myRole) : canEdit
  }
  const writablePages = pages.filter((p) =>
    p.myRole ? canEditSpace(p.myRole) : canEdit
  )

  const open = (doc: DocumentListItem) =>
    openViewer({
      documentId: doc.id,
      versionId: doc.currentVersion.id,
      versionNumber: doc.currentVersion.version,
      name: doc.name,
      mimetype: doc.currentVersion.mimetype,
      size: doc.currentVersion.size,
    })

  const handlers: FileActionHandlers = {
    onOpen: open,
    onVersions: (doc) =>
      setVersionsOf({ id: doc.id, name: doc.name, canWrite: canWrite(doc) }),
    onMove: setMoving,
    onDelete: setDeleting,
  }

  const remove = async (doc: DocumentListItem) => {
    try {
      await documentsApi.remove(doc.id)
      toast.success(td("deleted"))
      void refreshFiles()
    } catch (err) {
      toast.error(getErrorMessage(err))
    }
  }

  const dialogs = (
    <>
      {versionsOf && (
        <DocumentVersionTimeline
          documentId={versionsOf.id}
          name={versionsOf.name}
          isEditor={versionsOf.canWrite}
          onClose={() => setVersionsOf(null)}
          onRestored={() => void refreshFiles()}
        />
      )}
      {moving && (
        <MoveFileDialog
          doc={moving}
          pages={writablePages}
          canUseRoot={canManage}
          onMove={(pageId) => void moveFile(moving, pageId)}
          onClose={() => setMoving(null)}
        />
      )}
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {td("deleteConfirm", { name: deleting?.name ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => deleting && void remove(deleting)}
            >
              {td("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )

  return { handlers, canWrite, open, dialogs }
}
