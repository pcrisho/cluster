export const WHITEBOARD_MIN_HEIGHT = 240
export const WHITEBOARD_MAX_HEIGHT = 720
export const WHITEBOARD_DEFAULT_HEIGHT = 400
export const WHITEBOARD_MAX_TITLE_LENGTH = 200

/** Clamps a whiteboard block's height to the UI resize range (240..720 px). */
export function clampWhiteboardHeight(value: number): number {
  if (!Number.isFinite(value)) return WHITEBOARD_DEFAULT_HEIGHT
  return Math.max(
    WHITEBOARD_MIN_HEIGHT,
    Math.min(WHITEBOARD_MAX_HEIGHT, Math.round(value))
  )
}

/** Normalizes an embedded whiteboard title typed inline (trimmed, max 200 chars). */
export function normalizeWhiteboardTitle(raw: string): string {
  return raw.trim().slice(0, WHITEBOARD_MAX_TITLE_LENGTH)
}

/** What the block of an embedded board shows (pure, so it is tested without a browser). */
export type BlockState =
  | { kind: "missing" }
  | { kind: "empty"; canEdit: boolean }
  | { kind: "preview"; canEdit: boolean; revision: number }

export function blockState(
  attrs: { whiteboardId?: unknown; previewRevision?: unknown },
  editable: boolean
): BlockState {
  if (typeof attrs.whiteboardId !== "string" || !attrs.whiteboardId)
    return { kind: "missing" }
  const revision = Number(attrs.previewRevision) || 0
  return revision > 0
    ? { kind: "preview", canEdit: editable, revision }
    : { kind: "empty", canEdit: editable }
}
