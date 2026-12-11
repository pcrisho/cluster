"use client"

import dynamic from "next/dynamic"
import { Spinner } from "@/components/ui/spinner"
import type { ExcalidrawCollabCanvasProps } from "./excalidraw-collab-canvas"

declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string | string[]
  }
}

/**
 * The Excalidraw canvas, downloaded the first time a board opens. Its fonts come from the app
 * (public/excalidraw-assets, copied at build time), never from a CDN the CSP would block.
 */
export const WhiteboardCanvas = dynamic<ExcalidrawCollabCanvasProps>(
  () => {
    window.EXCALIDRAW_ASSET_PATH = "/excalidraw-assets/"
    return import("./excalidraw-collab-canvas")
  },
  {
    ssr: false,
    loading: () => (
      <div className="flex size-full items-center justify-center">
        <Spinner />
      </div>
    ),
  }
)
