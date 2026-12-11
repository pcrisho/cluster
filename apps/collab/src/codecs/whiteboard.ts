import { isDeepStrictEqual } from "node:util"
import {
  assertValidWhiteboardScene,
  type WhiteboardElement,
  type WhiteboardScene,
} from "@cluster/editor-schema"
import * as Y from "yjs"
import { InvalidContentError, readTitle, writeTitle } from "../convert"
import type { CollabFields } from "../types"

/**
 * `know.whiteboard` documents. Each Excalidraw element is one entry of the "elements" map keyed by
 * its id, so people editing different elements never overwrite each other; the browser decides
 * which version of one element wins (version, then versionNonce) before writing it. "files" holds
 * image metadata only (the bytes live in storage). Deleted elements stay in the map as tombstones
 * (`isDeleted`) for the browsers' reconciliation but are left out of the stored scene.
 */
export function whiteboardFieldsToYdoc(fields: CollabFields): Y.Doc {
  const scene = checkScene(fields.body)
  const doc = new Y.Doc()
  write(doc, scene, fields.title)
  return doc
}

export function whiteboardReplaceFields(doc: Y.Doc, fields: CollabFields): void {
  const scene = checkScene(fields.body)
  doc.transact(() => write(doc, scene, fields.title))
}

export function whiteboardYdocToFields(doc: Y.Doc): CollabFields {
  const copy = new Y.Doc()
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc))
  try {
    const elements = [...copy.getMap<WhiteboardElement>("elements").values()]
      .filter((e) => !(isRecord(e) && e.isDeleted))
      .sort(byIndex)
    const files = Object.fromEntries(copy.getMap("files").entries())
    const body = { schemaVersion: 1, elements, files }
    return {
      body: checkScene(body) as unknown as Record<string, unknown>,
      title: readTitle(copy),
    }
  } catch (error) {
    if (error instanceof InvalidContentError) throw error
    throw new InvalidContentError(
      error instanceof Error ? error.message : "invalid whiteboard"
    )
  }
}

export function whiteboardYdocToRepairedFields(doc: Y.Doc) {
  return { fields: whiteboardYdocToFields(doc), repaired: false }
}

/** Writes only what differs, so a revert leaves untouched elements alone. */
function write(doc: Y.Doc, scene: WhiteboardScene, title: string) {
  syncMap(
    doc.getMap("elements"),
    new Map(scene.elements.map((e) => [e.id, e]))
  )
  syncMap(doc.getMap("files"), new Map(Object.entries(scene.files)))
  writeTitle(doc, title)
}

function syncMap(target: Y.Map<unknown>, wanted: Map<string, unknown>) {
  for (const key of [...target.keys()])
    if (!wanted.has(key)) target.delete(key)
  for (const [key, value] of wanted)
    if (!isDeepStrictEqual(target.get(key), value)) target.set(key, value)
}

// Excalidraw orders by fractional index (plain string order); ties and unindexed elements by id.
function byIndex(a: WhiteboardElement, b: WhiteboardElement): number {
  const ai = a.index ?? ""
  const bi = b.index ?? ""
  if (ai !== bi) return ai < bi ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

function checkScene(body: unknown): WhiteboardScene {
  try {
    assertValidWhiteboardScene(body)
    return body
  } catch (error) {
    throw new InvalidContentError(
      error instanceof Error ? error.message : "invalid whiteboard"
    )
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
