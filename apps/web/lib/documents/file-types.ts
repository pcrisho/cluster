import {
  MAX_BYTES,
  fileTypeByMime,
  fileTypeByName,
  type FileGroup,
  type FileKind,
  type FileType,
} from "@cluster/editor-schema"
import { tPlain, type MessageKey } from "@/lib/i18n/plain"

export {
  acceptAttribute,
  canPreview,
  fileTypeByMime,
  isTextType,
  type FileGroup,
  type FileKind,
  type FileType,
} from "@cluster/editor-schema"

/** What the browser tells about a chosen, pasted or dropped file. */
export interface FileFacts {
  name: string
  type: string
  size: number
}

/** Types that say nothing about the file: the extension decides, as on the server. */
const GENERIC_TYPES = new Set(["", "application/octet-stream"])

/**
 * The catalog entry a file would be stored as, by the API's rule: a document's extension decides and
 * its declared type counts only without one; a video goes by its declared type, else its extension.
 */
export function catalogType(
  file: Pick<FileFacts, "name" | "type">,
  kind: FileKind = "document"
): FileType | null {
  if ((kind === "document" || kind === "attachment") && file.name.includes("."))
    return fileTypeByName(file.name, kind)
  const declared = GENERIC_TYPES.has(file.type.toLowerCase())
    ? null
    : fileTypeByMime(file.type, kind)
  return declared ?? fileTypeByName(file.name, kind)
}

/**
 * Where a pasted or dropped file goes: an image shown in the body, or a file card. HEIC and SVG
 * are images to the browser but only ever downloaded, so they become file cards.
 */
export function bodyUploadKind(
  file: Pick<FileFacts, "name" | "type">
): FileKind {
  return catalogType(file)?.inline ? "image" : "document"
}

/** The API's error code for a file it would refuse as `kind` (errors.codes in the catalogs). */
const TYPE_PROBLEM = {
  image: "IMAGE_TYPE_UNSUPPORTED",
  document: "FILE_TYPE_UNSUPPORTED",
  attachment: "FILE_TYPE_UNSUPPORTED",
  video: "VIDEO_TYPE_UNSUPPORTED",
  spreadsheet: "SPREADSHEET_TYPE_UNSUPPORTED",
} as const satisfies Record<FileKind, string>
const SIZE_PROBLEM = {
  image: "IMAGE_TOO_LARGE",
  document: "FILE_TOO_LARGE",
  attachment: "FILE_TOO_LARGE",
  video: "VIDEO_TOO_LARGE",
  spreadsheet: "SPREADSHEET_TOO_LARGE",
} as const satisfies Record<FileKind, string>

export type UploadProblem =
  | (typeof TYPE_PROBLEM)[FileKind]
  | (typeof SIZE_PROBLEM)[FileKind]
  | "FILE_TYPE_DISABLED"

/**
 * Why a file cannot be uploaded as `kind`, as the API's error code, or null when it can. Checked
 * before any request so a rejected file never leaves the browser. `groups` are the code file groups the
 * instance accepts (`useFileGroups`), for KNOW attachments.
 */
export function uploadProblemCode(
  kind: FileKind,
  file: FileFacts,
  groups: readonly FileGroup[] = []
): UploadProblem | null {
  const type = catalogType(
    file,
    kind === "video" || kind === "attachment" ? kind : "document"
  )
  if (!type || (kind === "image" && !type.inline)) return TYPE_PROBLEM[kind]
  if (type.group && !groups.includes(type.group)) return "FILE_TYPE_DISABLED"
  if (file.size > MAX_BYTES[kind]) return SIZE_PROBLEM[kind]
  return null
}

/** The same problem as a message in the person's language, or null. */
export function uploadProblem(
  kind: FileKind,
  file: FileFacts,
  groups?: readonly FileGroup[]
): string | null {
  const code = uploadProblemCode(kind, file, groups)
  return (
    code &&
    tPlain(`errors.codes.${code}`, { maxMb: MAX_BYTES[kind] / (1024 * 1024) })
  )
}

/** The catalog's English name of a type ("Power BI report") as its key in `fileTypes`. */
export const fileTypeKey = (label: string) =>
  label.toLowerCase().replace(/[^a-z0-9]/g, "")

/**
 * The catalog entry of a stored file. Code files are stored as plain text, so the name tells them
 * apart as long as it agrees with the stored type (the API's `documentType`).
 */
export function documentType(name: string, mimetype: string): FileType | null {
  const byName = fileTypeByName(name, "attachment")
  return byName?.mime === mimetype ? byName : fileTypeByMime(mimetype)
}

/**
 * "PDF", "Informe de Power BI"… in the person's language, a code file's extension ("SQL"), or null
 * for a type outside the catalog.
 */
export function fileTypeLabel(mimetype: string, name = ""): string | null {
  const type = documentType(name, mimetype)
  if (type?.group) return name.slice(name.lastIndexOf(".") + 1).toUpperCase()
  const label = type?.label
  return label ? tPlain(`fileTypes.${fileTypeKey(label)}` as MessageKey) : null
}
