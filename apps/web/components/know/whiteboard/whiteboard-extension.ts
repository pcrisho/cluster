"use client"

import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Slice } from "@tiptap/pm/model"
import { ReactNodeViewRenderer } from "@tiptap/react"
import { WhiteboardNode } from "@cluster/editor-schema"
import { WhiteboardBlockView } from "./whiteboard-block-view"
import { stripForeignWhiteboards, whiteboardIdsIn } from "./whiteboard-paste"

const KEY = new PluginKey("whiteboard-paste")

/**
 * View layer of the shared `whiteboard` node (schema in `@cluster/editor-schema`): the preview
 * block, and a paste guard so a block copied from another page never lands here.
 */
export const WhiteboardBlock = WhiteboardNode.extend({
  addNodeView() {
    return ReactNodeViewRenderer(WhiteboardBlockView)
  },

  addProseMirrorPlugins() {
    // Every board this editor has held, so cut and paste or a drag inside the page keeps it.
    const known = new Set<string>()
    return [
      new Plugin({
        key: KEY,
        view: (view) => {
          for (const id of whiteboardIdsIn(view.state.doc)) known.add(id)
          return {
            update: (next) => {
              for (const id of whiteboardIdsIn(next.state.doc)) known.add(id)
            },
          }
        },
        props: {
          transformPasted: (slice) =>
            new Slice(
              stripForeignWhiteboards(slice.content, known),
              slice.openStart,
              slice.openEnd
            ),
        },
      }),
    ]
  },
})
