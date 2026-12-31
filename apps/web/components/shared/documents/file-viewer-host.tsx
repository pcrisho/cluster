"use client"

import {
  createContext,
  useContext,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react"

import { FilePreviewDialog } from "@/components/shared/rich-text-editor/FilePreviewDialog"
import { documentsApi } from "@/lib/documents/api"

type OpenFile = Omit<ComponentProps<typeof FilePreviewDialog>, "onClose">

const FileViewerContext = createContext<(file: OpenFile) => void>((file) =>
  window.open(documentsApi.downloadUrl(file.documentId, file.versionId))
)

/** Opens a file in the viewer of the nearest `FileViewerHost` (downloads it when there is none). */
export const useFileViewer = () => useContext(FileViewerContext)

/**
 * Holds the one open file viewer. It sits above everything that opens files because the page tree,
 * "Contents" and the page body are mounted again when the window crosses the compact width, and an
 * edit in progress must survive that.
 */
export function FileViewerHost({
  onSaved,
  children,
}: {
  /** Any file was saved as a new version, whatever it was opened from. */
  onSaved: () => void
  children: ReactNode
}) {
  const [file, setFile] = useState<OpenFile | null>(null)
  return (
    <FileViewerContext value={setFile}>
      {children}
      {file ? (
        <FilePreviewDialog
          key={`${file.documentId}:${file.versionId}`}
          {...file}
          onSaved={(version) => {
            file.onSaved?.(version)
            onSaved()
          }}
          onClose={() => setFile(null)}
        />
      ) : null}
    </FileViewerContext>
  )
}
