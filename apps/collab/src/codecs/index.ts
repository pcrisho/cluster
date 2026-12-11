import type * as Y from "yjs"
import {
  fieldsToYdoc,
  replaceFields,
  ydocToFields,
  ydocToRepairedFields,
} from "../convert"
import type { CollabFields } from "../types"
import {
  whiteboardFieldsToYdoc,
  whiteboardReplaceFields,
  whiteboardYdocToFields,
  whiteboardYdocToRepairedFields,
} from "./whiteboard"

/** How a kind of document is turned into a Y.Doc and back. */
export interface Codec {
  fieldsToYdoc(fields: CollabFields): Y.Doc
  ydocToFields(doc: Y.Doc): CollabFields
  ydocToRepairedFields(doc: Y.Doc): { fields: CollabFields; repaired: boolean }
  replaceFields(doc: Y.Doc, fields: CollabFields): void
}

const prose: Codec = {
  fieldsToYdoc,
  ydocToFields,
  ydocToRepairedFields,
  replaceFields,
}

const whiteboard: Codec = {
  fieldsToYdoc: whiteboardFieldsToYdoc,
  ydocToFields: whiteboardYdocToFields,
  ydocToRepairedFields: whiteboardYdocToRepairedFields,
  replaceFields: whiteboardReplaceFields,
}

/** Rich-text documents (`know.page`, `know.space`) use the prose codec. */
export function codecFor(kind: string): Codec {
  return kind === "know.whiteboard" ? whiteboard : prose
}

export const isWhiteboard = (kind: string) => kind === "know.whiteboard"
