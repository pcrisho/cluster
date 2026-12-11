import { Extension } from "@tiptap/core"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { ySyncPluginKey } from "@tiptap/y-tiptap"

import {
  resolveAnchorInDoc,
  type CommentAnchor,
} from "@/lib/rich-text/comment-anchor"

export interface CommentHighlightItem {
  id: string
  anchor: CommentAnchor
}

export interface CommentHighlightMeta {
  threads?: CommentHighlightItem[]
  activeThreadId?: string | null
  hoveredThreadId?: string | null
}

interface CommentHighlightState {
  threads: CommentHighlightItem[]
  activeThreadId: string | null
  hoveredThreadId: string | null
  decorations: DecorationSet
  orphanedIds: string[]
}

export const commentHighlightPluginKey = new PluginKey<CommentHighlightState>(
  "knowCommentHighlights"
)

export interface CommentHighlightOptions {
  onSelectThread?: (threadId: string) => void
  onOrphanedChange?: (orphanedIds: string[]) => void
}

function buildDecorations(
  state: Parameters<
    NonNullable<Plugin<CommentHighlightState>["spec"]["state"]>["apply"]
  >[3],
  threads: CommentHighlightItem[],
  activeThreadId: string | null,
  hoveredThreadId: string | null
): { decorations: DecorationSet; orphanedIds: string[] } {
  const ySyncState = ySyncPluginKey.getState(state)
  const decos: Decoration[] = []
  const orphanedIds: string[] = []

  for (const thread of threads) {
    const range = resolveAnchorInDoc(state.doc, thread.anchor, ySyncState)
    if (!range) {
      orphanedIds.push(thread.id)
      continue
    }
    const classes = ["know-comment-highlight"]
    if (thread.id === activeThreadId) classes.push("is-active")
    if (thread.id === hoveredThreadId) classes.push("is-hovered")
    decos.push(
      Decoration.inline(range.from, range.to, {
        class: classes.join(" "),
        "data-comment-thread-id": thread.id,
      })
    )
  }

  return {
    decorations: DecorationSet.create(state.doc, decos),
    orphanedIds,
  }
}

/**
 * External-anchor highlight extension (docs/specs/know/page-comments D5).
 * Renders ProseMirror decorations without mutating the Yjs document or PageVersion history.
 */
export const CommentHighlightExtension =
  Extension.create<CommentHighlightOptions>({
    name: "knowCommentHighlights",

    addOptions() {
      return {
        onSelectThread: undefined,
        onOrphanedChange: undefined,
      }
    },

    addProseMirrorPlugins() {
      const options = this.options
      let lastOrphanKey = ""

      return [
        new Plugin<CommentHighlightState>({
          key: commentHighlightPluginKey,
          state: {
            init: () => ({
              threads: [],
              activeThreadId: null,
              hoveredThreadId: null,
              decorations: DecorationSet.empty,
              orphanedIds: [],
            }),
            apply: (tr, prev, _oldState, newState) => {
              const meta = tr.getMeta(commentHighlightPluginKey) as
                | CommentHighlightMeta
                | undefined
              if (!meta && !tr.docChanged) return prev

              const threads = meta?.threads ?? prev.threads
              const activeThreadId =
                meta?.activeThreadId !== undefined
                  ? meta.activeThreadId
                  : prev.activeThreadId
              const hoveredThreadId =
                meta?.hoveredThreadId !== undefined
                  ? meta.hoveredThreadId
                  : prev.hoveredThreadId

              const built = buildDecorations(
                newState,
                threads,
                activeThreadId,
                hoveredThreadId
              )
              const orphanKey = built.orphanedIds.join(",")
              if (orphanKey !== lastOrphanKey) {
                lastOrphanKey = orphanKey
                queueMicrotask(() =>
                  options.onOrphanedChange?.(built.orphanedIds)
                )
              }
              return {
                threads,
                activeThreadId,
                hoveredThreadId,
                decorations: built.decorations,
                orphanedIds: built.orphanedIds,
              }
            },
          },
          props: {
            decorations: (state) =>
              commentHighlightPluginKey.getState(state)?.decorations ??
              DecorationSet.empty,
            handleClick: (_view, _pos, event) => {
              const target = event.target as HTMLElement | null
              const mark = target?.closest<HTMLElement>(
                "[data-comment-thread-id]"
              )
              const threadId = mark?.dataset.commentThreadId
              if (threadId && options.onSelectThread) {
                options.onSelectThread(threadId)
                return false
              }
              return false
            },
          },
        }),
      ]
    },
  })
