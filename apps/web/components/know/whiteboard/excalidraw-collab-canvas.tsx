"use client"

import "@excalidraw/excalidraw/index.css"
import { useState } from "react"
import { useLocale } from "next-intl"
import { useTheme } from "next-themes"
import { Excalidraw } from "@excalidraw/excalidraw"
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types"
import type { CollabSnapshot } from "@/lib/collab/collab-session"
import { useWhiteboardCollab } from "./use-whiteboard-collab"

export interface ExcalidrawCollabCanvasProps {
  boardId: string
  collab: CollabSnapshot | null
  /** The page lets this person edit (collab still decides: a reader session is read-only). */
  canWrite: boolean
  /** The canvas is ready: exports and previews read the scene through it. */
  onApi?: (api: ExcalidrawImperativeAPI) => void
}

/**
 * Excalidraw bound to the live `know.whiteboard` document. Loaded only on demand (see
 * whiteboard-canvas.tsx): a page that merely shows a board's preview never downloads Excalidraw.
 */
export default function ExcalidrawCollabCanvas({
  boardId,
  collab,
  canWrite,
  onApi,
}: ExcalidrawCollabCanvasProps) {
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null)
  const { resolvedTheme } = useTheme()
  const locale = useLocale()
  // Nothing is drawn before the shared scene arrived, or it would be merged with the wrong base.
  const writable =
    canWrite && collab?.status === "connected" && (collab?.synced ?? false)
  const { onChange, onPointerUpdate } = useWhiteboardCollab({
    boardId,
    collab,
    api,
    canWrite: writable,
  })

  return (
    <div className="size-full min-h-0">
      <Excalidraw
        excalidrawAPI={(ready) => {
          setApi(ready)
          onApi?.(ready)
        }}
        isCollaborating
        viewModeEnabled={!writable}
        theme={resolvedTheme === "dark" ? "dark" : "light"}
        langCode={locale === "es" ? "es-ES" : "en"}
        onChange={onChange}
        onPointerUpdate={onPointerUpdate}
        UIOptions={{
          canvasActions: {
            loadScene: false,
            saveToActiveFile: false,
            export: false,
            saveAsImage: false,
          },
        }}
      />
    </div>
  )
}
