import { WhiteboardNode } from "@cluster/editor-schema"

import { tPlain } from "@/lib/i18n/plain"

/** The shared `whiteboard` node in static HTML (diffs, read-only fallback): a labelled placeholder. */
export const WhiteboardPlaceholder = WhiteboardNode.extend({
  renderHTML({ node }) {
    const label = tPlain("know.whiteboard.label")
    const title = typeof node.attrs.title === "string" ? node.attrs.title : ""
    // Before the translator is set (server prerender) tPlain returns the key: name the tool instead.
    const name = label.startsWith("know.") ? "Excalidraw" : label
    return [
      "div",
      { "data-type": "whiteboard", class: "whiteboard-placeholder" },
      title ? `${name}: ${title}` : name,
    ]
  },
})
