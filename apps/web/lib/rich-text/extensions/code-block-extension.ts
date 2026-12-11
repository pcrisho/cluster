import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight"
import { ReactNodeViewRenderer } from "@tiptap/react"
import { common, createLowlight } from "lowlight"

import { CodeBlockView } from "@/components/shared/rich-text-editor/CodeBlockView"

const lowlight = createLowlight(common)

/**
 * Client-only view layer for the schema's `codeBlock` node: adds syntax
 * highlighting (`lowlight` common set) and the language/copy header without
 * changing the shared schema.
 */
export const CodeBlockWithHighlight = CodeBlockLowlight.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockView)
  },
}).configure({
  lowlight,
  defaultLanguage: null,
})
