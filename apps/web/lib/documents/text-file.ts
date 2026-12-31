/** Bytes of a text file ↔ the text the viewer shows, keeping its encoding and its line endings. */

/** The most the in-app viewer opens and saves. */
export const TEXT_MAX_BYTES = 1024 * 1024

export type Eol = "\n" | "\r\n" | "\r"

export interface TextFile {
  /** Line endings are `\n` here and there is no BOM. */
  text: string
  encoding: "utf-8" | "utf-16le" | "utf-16be" | "windows-1252"
  bom: boolean
  /** The one the file uses most; `\n` when it has none. */
  eol: Eol
  mixedEol: boolean
}

export function decodeTextFile(bytes: Uint8Array): TextFile {
  const { encoding, bom } = detectEncoding(bytes)
  // The decoder drops the BOM by itself.
  const raw = new TextDecoder(encoding).decode(bytes)
  const counts = new Map<Eol, number>([
    ["\n", 0],
    ["\r\n", 0],
    ["\r", 0],
  ])
  for (const [eol] of raw.matchAll(/\r\n|\r|\n/g))
    counts.set(eol as Eol, counts.get(eol as Eol)! + 1)
  const used = [...counts].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
  return {
    text: raw.replace(/\r\n?/g, "\n"),
    encoding,
    bom,
    eol: used[0]?.[0] ?? "\n",
    mixedEol: used.length > 1,
  }
}

function detectEncoding(bytes: Uint8Array): Pick<TextFile, "encoding" | "bom"> {
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return { encoding: "utf-16le", bom: true }
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return { encoding: "utf-16be", bom: true }
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
    return { encoding: "utf-8", bom }
  } catch {
    return { encoding: "windows-1252", bom: false }
  }
}

/** The bytes to save for an edited UTF-8 `text`: with the line endings and the BOM of `source`. */
export function encodeTextFile(text: string, source: TextFile): Uint8Array {
  const own = source.eol === "\n" ? text : text.replaceAll("\n", source.eol)
  return new TextEncoder().encode(source.bom ? `\ufeff${own}` : own)
}

export type EditBlock =
  | "no-access"
  | "old-version"
  | "format-disabled"
  | "encoding"

/** The first reason a file cannot be edited in the viewer, or null. */
export function editBlock(input: {
  canWrite: boolean
  formatEnabled: boolean
  isCurrent: boolean
  encoding: TextFile["encoding"]
}): EditBlock | null {
  if (!input.canWrite) return "no-access"
  if (!input.isCurrent) return "old-version"
  if (!input.formatEnabled) return "format-disabled"
  return input.encoding === "utf-8" ? null : "encoding"
}

export type SaveBlock = "saving" | "unchanged" | "too-large"

/** Why an edit cannot be saved now, or null. */
export function saveBlock(input: {
  saving: boolean
  text: string
  savedText: string
  bytes: number
}): SaveBlock | null {
  if (input.saving) return "saving"
  if (input.text === input.savedText) return "unchanged"
  return input.bytes > TEXT_MAX_BYTES ? "too-large" : null
}
