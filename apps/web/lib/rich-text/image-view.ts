import { mergeAttributes } from "@tiptap/core"
import { ImageNode } from "@cluster/editor-schema"

import { getImageUrl } from "@/lib/images"

/** The shared `image` node, rendered with its storage key resolved to a browser URL. */
export const ImageWithUrl = ImageNode.extend({
  renderHTML({ node, HTMLAttributes }) {
    const img: [string, Record<string, unknown>] = [
      "img",
      mergeAttributes(HTMLAttributes, {
        src: getImageUrl(node.attrs.src) ?? "",
      }),
    ]
    const caption =
      typeof node.attrs.caption === "string" ? node.attrs.caption.trim() : ""
    const width = typeof node.attrs.width === "number" ? node.attrs.width : null
    if (!caption && !width) return img
    return [
      "figure",
      {
        class: "editor-image-figure",
        ...(width ? { "data-width": String(width) } : {}),
      },
      img,
      ...(caption ? [["figcaption", {}, caption]] : []),
    ]
  },
})
