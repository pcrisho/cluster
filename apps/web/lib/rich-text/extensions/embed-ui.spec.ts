import { getSchema } from "@tiptap/core"
import { EditorState } from "@tiptap/pm/state"
import { schemaExtensions } from "@cluster/editor-schema"

import {
  embedUiKey,
  embedUiPlugin,
  setEmbedUi,
} from "@/lib/rich-text/extensions/embed-ui"

const schema = getSchema(schemaExtensions)
const YT = "https://youtu.be/dQw4w9WgXcQ"

function stateWith(content: object[]) {
  return EditorState.create({
    schema,
    doc: schema.nodeFromJSON({ type: "doc", content }),
    plugins: [embedUiPlugin()],
  })
}
const embed = { type: "embed", attrs: { provider: "youtube", url: YT } }
const para = (text?: string) => ({
  type: "paragraph",
  ...(text ? { content: [{ type: "text", text }] } : {}),
})

describe("embed dialog state", () => {
  it("starts closed and opens to insert or to edit an embed", () => {
    let state = stateWith([para("a"), embed])
    expect(embedUiKey.getState(state)?.dialog).toBeNull()
    state = state.apply(setEmbedUi(state.tr, { dialog: { pos: null } }))
    expect(embedUiKey.getState(state)?.dialog).toEqual({ pos: null })
    state = state.apply(setEmbedUi(state.tr, { dialog: { pos: 3 } }))
    expect(embedUiKey.getState(state)?.dialog).toEqual({ pos: 3 })
  })

  it("follows the edited embed when content is inserted before it", () => {
    let state = stateWith([para("a"), embed])
    state = state.apply(setEmbedUi(state.tr, { dialog: { pos: 3 } }))
    state = state.apply(state.tr.insertText("bc", 1))
    expect(embedUiKey.getState(state)?.dialog).toEqual({ pos: 5 })
  })

  it("closes when the edited embed is deleted", () => {
    let state = stateWith([para("a"), embed])
    state = state.apply(setEmbedUi(state.tr, { dialog: { pos: 3 } }))
    state = state.apply(state.tr.delete(3, 4))
    expect(embedUiKey.getState(state)?.dialog).toBeNull()
  })

  it("stays open through a whole-document replace like the ones Yjs applies", () => {
    let state = stateWith([para("a"), embed])
    state = state.apply(setEmbedUi(state.tr, { dialog: { pos: 3 } }))
    state = state.apply(
      state.tr.replaceWith(0, state.doc.content.size, state.doc.content)
    )
    expect(embedUiKey.getState(state)?.dialog).toEqual({ pos: 3 })
  })
})
