"use client"

import { useCallback, useEffect, useRef } from "react"
import { toast } from "sonner"
import * as Y from "yjs"
import { CaptureUpdateAction } from "@excalidraw/excalidraw"
import type {
  AppState,
  BinaryFileData,
  BinaryFiles,
  Collaborator,
  ExcalidrawImperativeAPI,
  SocketId,
} from "@excalidraw/excalidraw/types"
import type {
  ExcalidrawElement,
  FileId,
} from "@excalidraw/excalidraw/element/types"
import { knowApi } from "@/lib/know-api"
import { getErrorMessage } from "@/lib/api"
import { tPlain } from "@/lib/i18n/plain"
import type { CollabSnapshot } from "@/lib/collab/collab-session"
import {
  changedElements,
  cursorPayload,
  mergeElements,
  pendingFileIds,
  toCollaborators,
  type Pointer,
  type SyncElement,
} from "./excalidraw-sync"
import {
  WHITEBOARD_IMAGE_MAX_BYTES,
  WHITEBOARD_IMAGE_TYPES,
} from "./whiteboard-files"

const LOCAL = "local"
/** Local edits reach the shared document at most this often; each write grows it. */
const WRITE_EVERY_MS = 80
const CURSOR_EVERY_MS = 50

type Element = ExcalidrawElement & SyncElement
const asSync = (elements: readonly ExcalidrawElement[]) =>
  elements as unknown as readonly SyncElement[]

/**
 * Keeps one Excalidraw canvas and the live `know.whiteboard` document in step: local edits go to
 * the "elements" map element by element, remote ones come back merged by version; pasted images
 * go to storage (only their metadata to "files"); pointers and selections travel by awareness.
 */
export function useWhiteboardCollab({
  boardId,
  collab,
  api,
  initialized,
  canWrite,
}: {
  boardId: string
  collab: CollabSnapshot | null
  api: ExcalidrawImperativeAPI | null
  /** How many times Excalidraw finished loading its own (empty) scene; 0 = not yet. */
  initialized: number
  canWrite: boolean
}) {
  const ydoc = collab?.ydoc ?? null
  const provider = collab?.provider ?? null
  const synced = collab?.synced ?? false

  /** Ids the shared map had the last time it was read: a missing one was removed remotely. */
  const syncedIds = useRef(new Set<string>())
  /** Remote copies handed to Excalidraw, by id, so unchanged elements keep their object. */
  const clones = useRef(new Map<string, Element>())
  const loadedFiles = useRef(new Set<string>())
  const uploading = useRef(new Set<string>())
  /** Files this browser refused or failed to store: never retried (Excalidraw keeps them in `files`). */
  const refused = useRef(new Set<string>())
  const pendingWrite = useRef<readonly ExcalidrawElement[] | null>(null)
  const writeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastCursor = useRef(0)
  const canWriteRef = useRef(canWrite)
  useEffect(() => {
    canWriteRef.current = canWrite
  }, [canWrite])

  const loadFiles = useCallback(
    async (elements: readonly SyncElement[]) => {
      if (!api || !ydoc) return
      const known = ydoc.getMap<{ mimeType: string; created?: number }>("files")
      const wanted = pendingFileIds(
        elements,
        new Set([...loadedFiles.current, ...uploading.current])
      ).filter((id) => known.has(id))
      for (const id of wanted) {
        loadedFiles.current.add(id)
        try {
          const { blob } = await knowApi.getWhiteboardAsset(boardId, id)
          const dataURL = await readAsDataUrl(blob)
          const meta = known.get(id)!
          api.addFiles([
            {
              id: id as FileId,
              mimeType: meta.mimeType as BinaryFileData["mimeType"],
              dataURL: dataURL as BinaryFileData["dataURL"],
              created: meta.created ?? Date.now(),
            },
          ])
        } catch {
          // Not stored yet (the author is still uploading): tried again when "files" changes.
          loadedFiles.current.delete(id)
        }
      }
    },
    [api, ydoc, boardId]
  )

  /** Applies the shared map to the canvas. */
  const applyRemote = useCallback(
    (changedKeys?: Iterable<string>) => {
      if (!api || !ydoc) return
      const shared = ydoc.getMap<Element>("elements")
      const keys = changedKeys ? [...changedKeys] : [...shared.keys()]
      for (const key of keys) {
        const value = shared.get(key)
        if (value) clones.current.set(key, structuredClone(value))
        else clones.current.delete(key)
      }
      const merged = mergeElements(
        asSync(api.getSceneElementsIncludingDeleted()) as Element[],
        clones.current.values(),
        syncedIds.current
      )
      syncedIds.current = new Set(shared.keys())
      api.updateScene({
        elements: merged as unknown as ExcalidrawElement[],
        captureUpdate: CaptureUpdateAction.NEVER,
      })
      void loadFiles(merged)
    },
    [api, ydoc, loadFiles]
  )

  // First paint from the shared document, then every remote change.
  useEffect(() => {
    if (!api || !ydoc || !synced || !initialized) return
    clones.current.clear()
    applyRemote()
    const elements = ydoc.getMap<Element>("elements")
    const files = ydoc.getMap("files")
    const onElements = (event: Y.YMapEvent<Element>) => {
      if (event.transaction.origin === LOCAL) return
      applyRemote(event.keysChanged)
    }
    const onFiles = () =>
      void loadFiles(asSync(api.getSceneElementsIncludingDeleted()))
    elements.observe(onElements)
    files.observe(onFiles)
    return () => {
      elements.unobserve(onElements)
      files.unobserve(onFiles)
    }
  }, [api, ydoc, synced, initialized, applyRemote, loadFiles])

  // Other writers' pointers and selections.
  useEffect(() => {
    const awareness = provider?.awareness
    if (!api || !awareness) return
    const update = () =>
      api.updateScene({
        collaborators: toCollaborators(
          awareness.getStates(),
          awareness.clientID
        ) as unknown as Map<SocketId, Collaborator>,
      })
    update()
    awareness.on("change", update)
    return () => awareness.off("change", update)
  }, [api, provider])

  const flush = useCallback(() => {
    writeTimer.current = null
    const elements = pendingWrite.current
    pendingWrite.current = null
    if (!elements || !ydoc || !canWriteRef.current) return
    const shared = ydoc.getMap<SyncElement>("elements")
    const changed = changedElements(asSync(elements), shared)
    if (changed.length === 0) return
    ydoc.transact(() => {
      for (const element of changed) shared.set(element.id, element)
    }, LOCAL)
    for (const element of changed) syncedIds.current.add(element.id)
  }, [ydoc])

  // Write what is left when the canvas goes away.
  useEffect(() => () => flush(), [flush])

  const uploadFiles = useCallback(
    async (files: BinaryFiles) => {
      if (!ydoc || !api) return
      const known = ydoc.getMap("files")
      for (const file of Object.values(files)) {
        if (known.has(file.id) || uploading.current.has(file.id)) continue
        if (loadedFiles.current.has(file.id) || refused.current.has(file.id))
          continue
        uploading.current.add(file.id)
        try {
          const blob = await (await fetch(file.dataURL)).blob()
          if (!WHITEBOARD_IMAGE_TYPES.includes(file.mimeType)) {
            throw new Error(tPlain("know.whiteboard.imageType"))
          }
          if (blob.size > WHITEBOARD_IMAGE_MAX_BYTES) {
            throw new Error(tPlain("know.whiteboard.imageTooLarge"))
          }
          await knowApi.uploadWhiteboardAsset(
            boardId,
            file.id,
            blob,
            `${file.id}.${file.mimeType.split("/")[1] ?? "png"}`
          )
          loadedFiles.current.add(file.id)
          ydoc.transact(() => {
            known.set(file.id, {
              id: file.id,
              mimeType: file.mimeType,
              created: file.created,
            })
          }, LOCAL)
        } catch (error) {
          refused.current.add(file.id)
          toast.error(getErrorMessage(error))
          removeImagesOf(api, file.id)
        } finally {
          uploading.current.delete(file.id)
        }
      }
    },
    [api, ydoc, boardId]
  )

  const onChange = useCallback(
    (
      elements: readonly ExcalidrawElement[],
      _appState: AppState,
      files: BinaryFiles
    ) => {
      if (!canWriteRef.current || !synced) return
      void uploadFiles(files)
      pendingWrite.current = elements
      writeTimer.current ??= setTimeout(flush, WRITE_EVERY_MS)
    },
    [flush, synced, uploadFiles]
  )

  const onPointerUpdate = useCallback(
    (payload: { pointer: Pointer; button: "up" | "down" }) => {
      if (!provider || !api || !canWriteRef.current) return
      const now = Date.now()
      if (now - lastCursor.current < CURSOR_EVERY_MS) return
      lastCursor.current = now
      provider.setAwarenessField(
        "cursor",
        cursorPayload(
          payload.pointer,
          payload.button,
          api.getAppState().selectedElementIds
        )
      )
    },
    [provider, api]
  )

  return { onChange, onPointerUpdate }
}

/** A refused image never stays on the board as a broken element. */
function removeImagesOf(api: ExcalidrawImperativeAPI, fileId: string) {
  api.updateScene({
    elements: api
      .getSceneElementsIncludingDeleted()
      .map((e) =>
        e.type === "image" && e.fileId === fileId && !e.isDeleted
          ? { ...e, isDeleted: true, version: e.version + 1 }
          : e
      ),
    captureUpdate: CaptureUpdateAction.NEVER,
  })
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
