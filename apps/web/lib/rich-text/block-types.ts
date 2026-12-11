import type { Editor } from "@tiptap/core"
import { isAllowedLinkHref } from "@cluster/editor-schema"

export type BlockKind =
  | "paragraph"
  | "heading1"
  | "heading2"
  | "heading3"
  | "bulletList"
  | "orderedList"
  | "taskList"
  | "blockquote"
  | "callout"
  | "details"
  | "codeBlock"

export const BLOCK_KINDS: readonly BlockKind[] = [
  "paragraph",
  "heading1",
  "heading2",
  "heading3",
  "bulletList",
  "orderedList",
  "taskList",
  "blockquote",
  "callout",
  "details",
  "codeBlock",
]

export function getActiveBlockKind(editor: Editor): BlockKind {
  if (editor.isActive("heading", { level: 1 })) return "heading1"
  if (editor.isActive("heading", { level: 2 })) return "heading2"
  if (editor.isActive("heading", { level: 3 })) return "heading3"
  if (editor.isActive("taskList")) return "taskList"
  if (editor.isActive("bulletList")) return "bulletList"
  if (editor.isActive("orderedList")) return "orderedList"
  if (editor.isActive("callout")) return "callout"
  if (editor.isActive("details")) return "details"
  if (editor.isActive("blockquote")) return "blockquote"
  if (editor.isActive("codeBlock")) return "codeBlock"
  return "paragraph"
}

export function turnBlockInto(editor: Editor, kind: BlockKind): void {
  const chain = editor.chain().focus()
  switch (kind) {
    case "paragraph":
      if (editor.isActive("details")) {
        chain.unsetDetails().run()
      } else {
        chain.clearNodes().run()
      }
      return
    case "heading1":
      chain.clearNodes().setHeading({ level: 1 }).run()
      return
    case "heading2":
      chain.clearNodes().setHeading({ level: 2 }).run()
      return
    case "heading3":
      chain.clearNodes().setHeading({ level: 3 }).run()
      return
    case "bulletList":
      chain.toggleBulletList().run()
      return
    case "orderedList":
      chain.toggleOrderedList().run()
      return
    case "taskList":
      chain.toggleTaskList().run()
      return
    case "blockquote":
      chain.toggleBlockquote().run()
      return
    case "callout":
      chain.toggleCallout({ tone: "info" }).run()
      return
    case "details":
      if (editor.isActive("details")) {
        chain.unsetDetails().run()
      } else {
        chain.setDetails().run()
      }
      return
    case "codeBlock":
      chain.toggleCodeBlock().run()
      return
  }
}

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i
const DOMAIN_LIKE = /^[^\s/]+\.[^\s/]{2,}(?:\/.*)?$/

/**
 * Normalizes user-entered URLs for the inline link editor: bare domains get
 * `https://`, and the result must pass the schema's strict protocol check.
 */
export function normalizeLinkUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const candidate =
    !HAS_SCHEME.test(trimmed) && DOMAIN_LIKE.test(trimmed)
      ? `https://${trimmed}`
      : trimmed
  return isAllowedLinkHref(candidate) ? candidate : null
}
