import {
  File,
  FileArchive,
  FileChartColumn,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType,
  Presentation,
} from "lucide-react"

import { documentType, fileTypeLabel } from "./file-types"
import { tPlain } from "@/lib/i18n/plain"

/**
 * Logical icon names. The lucide component is looked up in `ICONS_BY_NAME`
 * so its identity stays stable across renders (`react-hooks/static-components`
 * flags components created inside a render body).
 */
export type DocumentIconName =
  | "pdf"
  | "word"
  | "spreadsheet"
  | "presentation"
  | "chart"
  | "image"
  | "archive"
  | "code"
  | "file"

/** Map a stored file to a logical icon name, through the shared file catalog. */
export function getMimeIconName(mimetype: string, name = ""): DocumentIconName {
  const type = documentType(name, mimetype)
  if (!type) return "file"
  if (type.group) return "code"
  if (type.mime.startsWith("image/")) return "image"
  if (type.mime === "application/pdf") return "pdf"
  if (type.mime.startsWith("application/vnd.ms-powerbi")) return "chart"
  if (type.label.startsWith("Word")) return "word"
  if (type.label.startsWith("Excel") || type.mime === "text/csv")
    return "spreadsheet"
  if (type.label.startsWith("PowerPoint")) return "presentation"
  if (type.mime === "application/zip") return "archive"
  return "file"
}

const ICONS_BY_NAME: Record<DocumentIconName, typeof File> = {
  pdf: FileText,
  word: FileType,
  spreadsheet: FileSpreadsheet,
  presentation: Presentation,
  chart: FileChartColumn,
  image: FileImage,
  archive: FileArchive,
  code: FileCode,
  file: File,
}

/** The lucide icon of a file; without its `name` a code file looks like plain text. */
export function DocumentIcon({
  mimetype,
  name,
  className,
}: {
  mimetype: string
  name?: string
  className?: string
}) {
  const Icon = ICONS_BY_NAME[getMimeIconName(mimetype, name)]
  return <Icon className={className} />
}

/** Format a byte count for human display. */
export function formatFileSize(bytes: number): string {
  if (bytes === 0) return "0 B"
  const k = 1024
  const units = ["B", "KB", "MB", "GB"]
  const i = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(k))
  )
  return `${(bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`
}

/** Human label of a file's type ("PDF", "Power BI report", "SQL"), in the person's language. */
export function getMimeLabel(mimetype: string, name?: string): string {
  return fileTypeLabel(mimetype, name) ?? tPlain("fileTypes.file")
}

/** Where a file lives, with `?file=` so the page (or the space home) opens its viewer. */
export function fileHref(file: {
  id: string
  spaceId: string
  pageId: string | null
}): string {
  const base = `/know/spaces/${file.spaceId}${file.pageId ? `/${file.pageId}` : ""}`
  return `${base}?file=${file.id}`
}
