"use client"

import { ReactNodeViewRenderer } from "@tiptap/react"
import { EmbedNode } from "@cluster/editor-schema"

import { EmbedBlockView } from "@/components/shared/rich-text-editor/EmbedBlockView"
import { embedUiPlugin, setEmbedUi } from "@/lib/rich-text/extensions/embed-ui"

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    embed: {
      /** Opens the URL dialog to insert an embed, or to edit the one at `pos`. */
      openEmbedDialog: (pos?: number) => ReturnType
      closeEmbedDialog: () => ReturnType
    }
  }
}

/**
 * View layer of the shared `embed` node: the iframe card (`EmbedBlockView`)
 * and the UI state the URL dialog and the paste prompt follow. The schema and its validation live
 * in `@cluster/editor-schema`.
 */
export const EmbedWithView = EmbedNode.extend({
  addNodeView() {
    return ReactNodeViewRenderer(EmbedBlockView)
  },

  addCommands() {
    return {
      openEmbedDialog:
        (pos) =>
        ({ tr, dispatch }) => {
          if (dispatch) setEmbedUi(tr, { dialog: { pos: pos ?? null } })
          return true
        },
      closeEmbedDialog:
        () =>
        ({ tr, dispatch }) => {
          if (dispatch) setEmbedUi(tr, { dialog: null })
          return true
        },
    }
  },

  addProseMirrorPlugins() {
    return [embedUiPlugin()]
  },
})
