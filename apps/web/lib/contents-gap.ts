import { compareNames } from "@/lib/tree-gap"

/** A row of "Contents" in manual order: its pages (tree order), then its files (by name). */
export interface ContentsRow {
  key: string
  kind: "page" | "file"
  id: string
  name: string
}

/**
 * Where the gap opens in `rows` (without the dragged row): a page among the pages only, at the
 * slot under the pointer; a file at its place by name among the files.
 */
export function contentsSlot(
  rows: ContentsRow[],
  pointerSlot: number,
  item: { kind: "page" } | { kind: "file"; name: string }
): number {
  const pages = rows.filter((r) => r.kind === "page").length
  if (item.kind === "page") return Math.min(pointerSlot, pages)
  const after = rows.findIndex(
    (r) => r.kind === "file" && compareNames(item.name, r.name) < 0
  )
  return after < 0 ? rows.length : after
}

/**
 * The page row whose middle half holds `y`: resting there puts the dragged item inside it.
 * The edges stay for reordering.
 */
export function pageUnder(
  rows: ContentsRow[],
  boxes: readonly { top: number; height: number }[],
  y: number
): string | null {
  for (let i = 0; i < rows.length; i++) {
    const { top, height } = boxes[i]
    if (
      rows[i].kind === "page" &&
      y >= top + height / 4 &&
      y <= top + (height * 3) / 4
    )
      return rows[i].id
  }
  return null
}
