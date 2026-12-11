"use client"

import { useRef } from "react"
import { useTranslations } from "next-intl"
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types"
import { XIcon } from "lucide-react"
import { useCollabDocument } from "@/lib/collab/use-collab-document"
import { knowApi } from "@/lib/know-api"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { SyncStatus } from "@/components/shared/collab/sync-status"
import { PresenceAvatars } from "@/components/shared/collab/presence-avatars"
import { WhiteboardCanvas } from "./whiteboard-canvas"

/**
 * An embedded board, full screen. Closing it refreshes the light and dark previews the page shows
 * (quietly: a preview that cannot be saved leaves the previous one).
 */
export function WhiteboardModal({
  boardId,
  title,
  canWrite,
  onClose,
  onPreview,
}: {
  boardId: string
  title: string
  canWrite: boolean
  onClose: () => void
  /** The new preview revision (0 when the board is empty). */
  onPreview: (revision: number) => void
}) {
  const t = useTranslations("know.whiteboard")
  const collab = useCollabDocument({ kind: "know.whiteboard", id: boardId })
  const api = useRef<ExcalidrawImperativeAPI | null>(null)

  const close = () => {
    const current = api.current
    // Read before the canvas unmounts.
    const scene = current && {
      elements: current.getSceneElements(),
      appState: current.getAppState(),
      files: current.getFiles(),
    }
    onClose()
    if (!canWrite || !scene) return
    if (scene.elements.length === 0) return onPreview(0)
    void (async () => {
      try {
        const { previewSvgs } = await import("./whiteboard-export")
        const { lightSvg, darkSvg } = await previewSvgs(scene)
        const { data } = await knowApi.putWhiteboardPreview(
          boardId,
          lightSvg,
          darkSvg
        )
        onPreview(data.previewRevision)
      } catch {
        // shortcut: a too-large or failed preview keeps the old one; the board itself is saved by collab.
      }
    })()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        showCloseButton={false}
        // Escape belongs to Excalidraw (deselect, leave a tool); the close button ends the session.
        onEscapeKeyDown={(e) => e.preventDefault()}
        className="flex h-[92dvh] w-[96vw] max-w-[96vw] flex-col gap-0 p-0 sm:max-w-[96vw]"
      >
        <div className="flex items-center gap-2 border-b px-3 py-2">
          <DialogTitle className="min-w-0 flex-1 truncate text-sm font-medium">
            {title || t("untitled")}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t("label")}
          </DialogDescription>
          {collab && <PresenceAvatars peers={collab.peers} />}
          <SyncStatus savingState="idle" collabStatus={collab?.status} />
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("close")}
            onClick={close}
          >
            <XIcon />
          </Button>
        </div>
        <div className="min-h-0 flex-1">
          <WhiteboardCanvas
            key={collab?.generation ?? 0}
            boardId={boardId}
            collab={collab}
            canWrite={canWrite}
            onApi={(ready) => {
              api.current = ready
            }}
          />
        </div>
      </DialogContent>
    </Dialog>
  )
}
