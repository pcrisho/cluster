import { parseEmbedUrl } from "@cluster/editor-schema"
import { closeHistory } from "@tiptap/pm/history"
import {
  Plugin,
  PluginKey,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state"

import { embedAttrs } from "@/lib/rich-text/embeds"

/**
 * Editor-local UI of embeds, kept in ProseMirror state so the React hosts
 * (`EmbedUrlDialog`, `EmbedPastePrompt`) can follow it:
 * - `dialog`: the URL dialog, open to insert (`pos: null`) or to edit the embed at `pos`;
 * - `paste`: the "Keep as link / Embed" prompt for the URL just pasted in the paragraph at `pos`.
 */
export interface EmbedUiState {
  dialog: { pos: number | null } | null
  paste: { pos: number; url: string } | null
}

export const embedUiKey = new PluginKey<EmbedUiState>("embed-ui")

const CLOSED: EmbedUiState = { dialog: null, paste: null }

/** Marks `tr` to change part of the embed UI state. */
export function setEmbedUi(
  tr: Transaction,
  change: Partial<EmbedUiState>
): Transaction {
  return tr.setMeta(embedUiKey, change)
}

/** The URL to offer as an embed when `text` is pasted, or null to paste normally. */
export function pastedEmbedUrl(
  state: EditorState,
  text: string
): string | null {
  const { selection } = state
  const parent = selection.$from.parent
  if (!selection.empty || parent.type.name !== "paragraph") return null
  if (parent.content.size > 0) return null
  const url = text.trim()
  if (!url || /\s/.test(url)) return null
  return parseEmbedUrl(url) ? url : null
}

/** Inserts `url` as a link at the cursor and opens the prompt for its paragraph. */
export function pasteAsLink(state: EditorState, url: string): Transaction {
  const { $from } = state.selection
  const link = state.schema.marks.link.create({ href: url })
  const tr = state.tr.insert($from.pos, state.schema.text(url, [link]))
  return setEmbedUi(tr, { paste: { pos: $from.before(), url } })
}

/** Replaces the pasted link's paragraph with the embed, as its own undo step; null when the prompt is gone. */
export function convertPastedEmbed(state: EditorState): Transaction | null {
  const paste = embedUiKey.getState(state)?.paste
  const node = paste && state.doc.nodeAt(paste.pos)
  const parsed = paste && parseEmbedUrl(paste.url)
  if (!paste || !node || !parsed) return null
  const embed = state.schema.nodes.embed.create(embedAttrs(parsed))
  const tr = state.tr.replaceWith(paste.pos, paste.pos + node.nodeSize, embed)
  return setEmbedUi(closeHistory(tr), { paste: null })
}

/** The prompt stays only while its paragraph still holds just the pasted URL and the cursor is in it. */
function followPaste(
  paste: EmbedUiState["paste"],
  tr: Transaction,
  state: EditorState
): EmbedUiState["paste"] {
  if (!paste || (!tr.docChanged && !tr.selectionSet)) return paste
  const pos = follow(paste.pos, tr, state)
  const node = pos === null ? null : state.doc.nodeAt(pos)
  if (
    pos === null ||
    node?.type.name !== "paragraph" ||
    node.textContent !== paste.url
  ) {
    return null
  }
  const { from } = state.selection
  if (from <= pos || from >= pos + node.nodeSize) return null
  return pos === paste.pos ? paste : { ...paste, pos }
}

function followDialog(
  dialog: EmbedUiState["dialog"],
  tr: Transaction,
  state: EditorState
): EmbedUiState["dialog"] {
  if (dialog?.pos == null || !tr.docChanged) return dialog
  const pos = follow(dialog.pos, tr, state)
  return pos === null || state.doc.nodeAt(pos)?.type.name !== "embed"
    ? null
    : pos === dialog.pos
      ? dialog
      : { pos }
}

/**
 * `pos` after `tr`. Yjs applies remote changes (and its undo) as one replace of the whole
 * document, which "deletes" every position: then the old position is kept and the caller
 * checks the node still there.
 */
function follow(
  pos: number,
  tr: Transaction,
  state: EditorState
): number | null {
  const mapped = tr.mapping.mapResult(pos)
  const next = mapped.deleted ? pos : mapped.pos
  return next < state.doc.content.size ? next : null
}

export const EMBED_PASTE_PROMPT_ATTR = "data-embed-paste-prompt"
export const EMBED_PASTE_PRIMARY_ATTR = "data-embed-paste-primary"

export function embedUiPlugin() {
  return new Plugin<EmbedUiState>({
    key: embedUiKey,
    state: {
      init: () => CLOSED,
      apply(tr, prev, _old, next) {
        const change = tr.getMeta(embedUiKey) as
          | Partial<EmbedUiState>
          | undefined
        const dialog =
          change && "dialog" in change
            ? (change.dialog ?? null)
            : followDialog(prev.dialog, tr, next)
        const paste =
          change && "paste" in change
            ? (change.paste ?? null)
            : followPaste(prev.paste, tr, next)
        return dialog === prev.dialog && paste === prev.paste
          ? prev
          : { dialog, paste }
      },
    },
    props: {
      handlePaste(view, event) {
        const text = event.clipboardData?.getData("text/plain") ?? ""
        const url = pastedEmbedUrl(view.state, text)
        if (!url) return false
        event.preventDefault()
        view.dispatch(pasteAsLink(view.state, url))
        return true
      },
      handleKeyDown(view, event) {
        if (!embedUiKey.getState(view.state)?.paste) return false
        if (event.key === "Escape") {
          view.dispatch(setEmbedUi(view.state.tr, { paste: null }))
          return true
        }
        // Tab or ArrowDown moves keyboard focus into the floating "Keep as link / Embed" prompt.
        if (
          (event.key === "Tab" && !event.shiftKey) ||
          event.key === "ArrowDown"
        ) {
          const target = document.querySelector<HTMLElement>(
            `[${EMBED_PASTE_PRIMARY_ATTR}]`
          )
          if (target) {
            event.preventDefault()
            target.focus()
            return true
          }
        }
        return false
      },
      handleDOMEvents: {
        blur(view, event) {
          if (!embedUiKey.getState(view.state)?.paste) return false
          const next = (event as FocusEvent).relatedTarget
          if (
            next instanceof Element &&
            next.closest(`[${EMBED_PASTE_PROMPT_ATTR}]`)
          ) {
            return false
          }
          view.dispatch(setEmbedUi(view.state.tr, { paste: null }))
          return false
        },
      },
    },
  })
}
