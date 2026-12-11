import { ReactNodeViewRenderer } from "@tiptap/react"
import { CalloutNode } from "@cluster/editor-schema"

import { CalloutView } from "@/components/shared/rich-text-editor/CalloutView"

export const CalloutWithView = CalloutNode.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CalloutView)
  },
})
