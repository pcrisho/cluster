import { Extension, type Editor } from "@tiptap/core"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"

interface RangeMark {
  from: number
  to: number
}

interface DragFeedbackState {
  dragging: RangeMark | null
  dropped: RangeMark | null
}

type DragFeedbackMeta =
  | { type: "dragStart"; from: number; to: number }
  | { type: "dragEnd" }
  | { type: "clearDropped" }

const DRAG_FEEDBACK_KEY = new PluginKey<DragFeedbackState>("dragFeedback")
const SETTLE_MS = 320

function clampBlockRange(
  docSize: number,
  from: number,
  to: number
): RangeMark | null {
  if (from < 0 || to > docSize || from >= to) return null
  return { from, to }
}

/** Dims the block currently being dragged via `EditorDragHandle`. */
export function markDraggingBlock(
  editor: Editor,
  from: number,
  to: number
): void {
  if (editor.isDestroyed) return
  editor.view.dispatch(
    editor.state.tr
      .setMeta(DRAG_FEEDBACK_KEY, {
        type: "dragStart",
        from,
        to,
      } satisfies DragFeedbackMeta)
      .setMeta("addToHistory", false)
  )
}

/** Clears the dimmed-block decoration when dragging finishes or cancels. */
export function clearDraggingBlock(editor: Editor): void {
  if (editor.isDestroyed) return
  editor.view.dispatch(
    editor.state.tr
      .setMeta(DRAG_FEEDBACK_KEY, {
        type: "dragEnd",
      } satisfies DragFeedbackMeta)
      .setMeta("addToHistory", false)
  )
}

/**
 * Client-only visual feedback for block drag-and-drop: dims the source block
 * while dragging and flashes a brief settle highlight where it lands.
 */
export const DragFeedback = Extension.create({
  name: "dragFeedback",

  addProseMirrorPlugins() {
    let settleTimer: ReturnType<typeof setTimeout> | null = null

    return [
      new Plugin<DragFeedbackState>({
        key: DRAG_FEEDBACK_KEY,
        state: {
          init: () => ({ dragging: null, dropped: null }),
          apply(tr, prev, _oldState, newState) {
            const meta = tr.getMeta(DRAG_FEEDBACK_KEY) as
              | DragFeedbackMeta
              | undefined
            if (meta?.type === "dragStart") {
              return {
                dragging: clampBlockRange(
                  newState.doc.content.size,
                  meta.from,
                  meta.to
                ),
                dropped: null,
              }
            }
            if (meta?.type === "dragEnd") {
              return { ...prev, dragging: null }
            }
            if (meta?.type === "clearDropped") {
              return { ...prev, dropped: null }
            }

            // A document change while dragging means the block was dropped:
            // highlight its new block range briefly to confirm where it landed.
            if (prev.dragging && tr.docChanged) {
              const { selection } = newState
              const from = selection.from
              const to = selection.to
              let landed: RangeMark | null = null
              if (from < to && newState.doc.nodeAt(from)) {
                const node = newState.doc.nodeAt(from)!
                landed = clampBlockRange(
                  newState.doc.content.size,
                  from,
                  from + node.nodeSize
                )
              } else if (selection.$from.depth >= 1) {
                const blockStart = selection.$from.before(1)
                const blockNode = newState.doc.nodeAt(blockStart)
                if (blockNode) {
                  landed = clampBlockRange(
                    newState.doc.content.size,
                    blockStart,
                    blockStart + blockNode.nodeSize
                  )
                }
              }
              return { dragging: null, dropped: landed }
            }

            if (!tr.docChanged) return prev
            return {
              dragging: prev.dragging
                ? clampBlockRange(
                    newState.doc.content.size,
                    tr.mapping.map(prev.dragging.from),
                    tr.mapping.map(prev.dragging.to)
                  )
                : null,
              dropped: prev.dropped
                ? clampBlockRange(
                    newState.doc.content.size,
                    tr.mapping.map(prev.dropped.from),
                    tr.mapping.map(prev.dropped.to)
                  )
                : null,
            }
          },
        },
        props: {
          decorations(state) {
            const pluginState = DRAG_FEEDBACK_KEY.getState(state)
            if (!pluginState) return null
            const decos: Decoration[] = []
            if (pluginState.dragging) {
              const { from, to } = pluginState.dragging
              const node = state.doc.nodeAt(from)
              if (node && from + node.nodeSize === to) {
                decos.push(
                  Decoration.node(from, to, { class: "editor-dragging-block" })
                )
              }
            }
            if (pluginState.dropped) {
              const { from, to } = pluginState.dropped
              const node = state.doc.nodeAt(from)
              if (node && from + node.nodeSize === to) {
                decos.push(
                  Decoration.node(from, to, { class: "editor-dropped-block" })
                )
              }
            }
            return decos.length ? DecorationSet.create(state.doc, decos) : null
          },
        },
        view(view) {
          return {
            update(currentView, prevState) {
              const prev = DRAG_FEEDBACK_KEY.getState(prevState)?.dropped
              const next = DRAG_FEEDBACK_KEY.getState(
                currentView.state
              )?.dropped
              if (next && next !== prev) {
                if (settleTimer) clearTimeout(settleTimer)
                settleTimer = setTimeout(() => {
                  settleTimer = null
                  if (currentView.isDestroyed) return
                  currentView.dispatch(
                    currentView.state.tr
                      .setMeta(DRAG_FEEDBACK_KEY, {
                        type: "clearDropped",
                      } satisfies DragFeedbackMeta)
                      .setMeta("addToHistory", false)
                  )
                }, SETTLE_MS)
              }
            },
            destroy() {
              if (settleTimer) {
                clearTimeout(settleTimer)
                settleTimer = null
              }
              void view
            },
          }
        },
      }),
    ]
  },
})
