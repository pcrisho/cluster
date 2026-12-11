/**
 * Pure rules for keeping an Excalidraw scene and the shared Y.Doc of a whiteboard in step. Every
 * element is one entry of the "elements" Y.Map keyed by id; when two copies of one element meet,
 * the higher `version` wins and a tie goes to the lower `versionNonce` (Excalidraw's own rule), so
 * every browser picks the same one. Deleted elements stay as tombstones (`isDeleted`).
 */

/** The fields of an Excalidraw element these rules read; the rest travels untouched. */
export interface SyncElement {
  id: string
  type: string
  version: number
  versionNonce: number
  isDeleted?: boolean
  index?: string | null
  fileId?: string | null
  [key: string]: unknown
}

/** The server drops a cursor whose JSON is longer than this (apps/collab awareness.ts). */
export const MAX_CURSOR_BYTES = 2000

/** True when `a` should replace `b` (same element). */
export function wins(a: SyncElement, b: SyncElement): boolean {
  if (a.version !== b.version) return a.version > b.version
  return a.versionNonce < b.versionNonce
}

/**
 * Local elements to write to the shared map: new ones and those whose local copy wins. Written as
 * plain copies, never Excalidraw's live (mutable) objects.
 */
export function changedElements(
  local: readonly SyncElement[],
  shared: { get(id: string): SyncElement | undefined }
): SyncElement[] {
  const out: SyncElement[] = []
  for (const element of local) {
    const current = shared.get(element.id)
    if (!current || wins(element, current)) out.push({ ...element })
  }
  return out
}

/**
 * The scene after remote changes: per id the winning copy, ordered by fractional index. A local
 * element missing from the shared map is kept while it was never synced (it is about to be
 * written) and dropped once it was (the server went back to a saved scene).
 */
export function mergeElements<T extends SyncElement>(
  local: readonly T[],
  remote: Iterable<T>,
  synced: ReadonlySet<string> = new Set()
): T[] {
  const byId = new Map<string, T>()
  const remoteIds = new Set<string>()
  for (const element of remote) {
    byId.set(element.id, element)
    remoteIds.add(element.id)
  }
  for (const element of local) {
    const other = byId.get(element.id)
    if (other) {
      if (wins(element, other)) byId.set(element.id, element)
    } else if (!synced.has(element.id)) byId.set(element.id, element)
  }
  return [...byId.values()].sort(byIndex)
}

function byIndex(a: SyncElement, b: SyncElement): number {
  const ai = a.index ?? ""
  const bi = b.index ?? ""
  if (ai !== bi) return ai < bi ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** File ids of live images whose bytes this browser does not have yet. */
export function pendingFileIds(
  elements: readonly SyncElement[],
  loaded: ReadonlySet<string>
): string[] {
  const ids = new Set<string>()
  for (const e of elements)
    if (e.type === "image" && !e.isDeleted && e.fileId && !loaded.has(e.fileId))
      ids.add(e.fileId)
  return [...ids]
}

export interface Pointer {
  x: number
  y: number
  tool: "pointer" | "laser"
}

export interface CursorPayload {
  pointer: Pointer
  button: "up" | "down"
  selectedElementIds: string[]
}

const round = (n: number) => Math.round(n * 100) / 100

/** What this tab sends as its awareness `cursor`, always small enough for the server to relay. */
export function cursorPayload(
  pointer: Pointer,
  button: "up" | "down",
  selection: Readonly<Record<string, boolean>>
): CursorPayload {
  const payload: CursorPayload = {
    pointer: { x: round(pointer.x), y: round(pointer.y), tool: pointer.tool },
    button,
    selectedElementIds: Object.keys(selection).filter((id) => selection[id]),
  }
  // Big selections lose ids from the end until the payload fits.
  while (
    JSON.stringify(payload).length >= MAX_CURSOR_BYTES &&
    payload.selectedElementIds.length > 0
  )
    payload.selectedElementIds = payload.selectedElementIds.slice(
      0,
      Math.floor(payload.selectedElementIds.length / 2)
    )
  return payload
}

interface PeerState {
  user?: {
    userId?: string
    name?: string
    color?: string
    avatarUrl?: string | null
    mode?: "READ" | "WRITE"
  }
  cursor?: Partial<CursorPayload>
}

/** Excalidraw's collaborator shape (kept structural so this file never imports Excalidraw). */
export interface WhiteboardCollaborator {
  id: string
  username: string
  color: { background: string; stroke: string }
  avatarUrl?: string
  pointer?: Pointer
  button?: "up" | "down"
  selectedElementIds?: Record<string, true>
}

/**
 * Other writers' pointers and selections for Excalidraw, keyed by awareness client id. The server
 * rewrote `user` (no spoofing); readers never send a cursor and are shown by the presence avatars.
 */
export function toCollaborators(
  states: ReadonlyMap<number, unknown>,
  selfClientId: number
): Map<string, WhiteboardCollaborator> {
  const out = new Map<string, WhiteboardCollaborator>()
  for (const [clientId, raw] of states) {
    if (clientId === selfClientId) continue
    const { user, cursor } = (raw ?? {}) as PeerState
    if (typeof user?.userId !== "string" || user.mode === "READ") continue
    const color = user.color || "#888888"
    const collaborator: WhiteboardCollaborator = {
      id: user.userId,
      username: user.name ?? "",
      color: { background: color, stroke: color },
      ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
    }
    const pointer = cursor?.pointer
    if (
      pointer &&
      Number.isFinite(pointer.x) &&
      Number.isFinite(pointer.y) &&
      (pointer.tool === "pointer" || pointer.tool === "laser")
    ) {
      collaborator.pointer = { x: pointer.x, y: pointer.y, tool: pointer.tool }
      collaborator.button = cursor?.button === "down" ? "down" : "up"
    }
    if (Array.isArray(cursor?.selectedElementIds))
      collaborator.selectedElementIds = Object.fromEntries(
        cursor.selectedElementIds
          .filter((id): id is string => typeof id === "string")
          .map((id) => [id, true as const])
      )
    out.set(String(clientId), collaborator)
  }
  return out
}
