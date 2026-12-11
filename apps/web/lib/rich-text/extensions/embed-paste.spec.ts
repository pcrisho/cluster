import { getSchema } from "@tiptap/core"
import { history, undo } from "@tiptap/pm/history"
import { EditorState, TextSelection } from "@tiptap/pm/state"
import { schemaExtensions } from "@cluster/editor-schema"

import {
  convertPastedEmbed,
  embedUiKey,
  embedUiPlugin,
  pasteAsLink,
  pastedEmbedUrl,
  setEmbedUi,
} from "@/lib/rich-text/extensions/embed-ui"

const schema = getSchema(schemaExtensions)
const YT = "https://youtu.be/dQw4w9WgXcQ"

const para = (text?: string) => ({
  type: "paragraph",
  ...(text ? { content: [{ type: "text", text }] } : {}),
})

/** A state whose cursor sits at `cursor` (default: inside the first block). */
function stateWith(content: object[], cursor = 1) {
  const doc = schema.nodeFromJSON({ type: "doc", content })
  return EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, cursor),
    plugins: [history(), embedUiPlugin()],
  })
}

const paste = (state: EditorState) => embedUiKey.getState(state)?.paste

describe("pastedEmbedUrl", () => {
  it("offers a lone supported URL pasted in an empty paragraph", () => {
    expect(pastedEmbedUrl(stateWith([para()]), `  ${YT}\n`)).toBe(YT)
  })

  it("leaves text around the URL, a paragraph with text and unsupported URLs alone", () => {
    expect(pastedEmbedUrl(stateWith([para()]), `Look: ${YT}`)).toBeNull()
    expect(pastedEmbedUrl(stateWith([para()]), `${YT}\n${YT}`)).toBeNull()
    expect(pastedEmbedUrl(stateWith([para("hi")], 3), YT)).toBeNull()
    expect(
      pastedEmbedUrl(stateWith([para()]), "https://example.com/video")
    ).toBeNull()
  })

  it("never offers it inside a code block", () => {
    const state = stateWith([{ type: "codeBlock" }])
    expect(pastedEmbedUrl(state, YT)).toBeNull()
  })

  it("needs a collapsed selection", () => {
    const state = stateWith([para("abc")])
    const ranged = state.apply(
      state.tr.setSelection(TextSelection.create(state.doc, 1, 3))
    )
    expect(pastedEmbedUrl(ranged, YT)).toBeNull()
  })
})

describe("pasteAsLink and convertPastedEmbed", () => {
  function pasted() {
    const state = stateWith([para("before"), para()], 9)
    return state.apply(pasteAsLink(state, YT))
  }

  it("inserts the URL as a link and opens the prompt on that paragraph", () => {
    const state = pasted()
    const node = state.doc.child(1)
    expect(node.textContent).toBe(YT)
    expect(node.firstChild?.marks[0]?.type.name).toBe("link")
    expect(node.firstChild?.marks[0]?.attrs.href).toBe(YT)
    expect(paste(state)).toEqual({ pos: 8, url: YT })
  })

  it("turns the paragraph into an embed in one step that undo reverts to the link", () => {
    let state = pasted()
    state = state.apply(convertPastedEmbed(state)!)
    expect(state.doc.child(1).type.name).toBe("embed")
    expect(state.doc.child(1).attrs).toMatchObject({
      provider: "youtube",
      url: YT,
    })
    expect(paste(state)).toBeNull()

    undo(state, (tr) => {
      state = state.apply(tr)
    })
    expect(state.doc.child(1).type.name).toBe("paragraph")
    expect(state.doc.child(1).textContent).toBe(YT)
  })

  it("closes the prompt when the person keeps typing", () => {
    let state = pasted()
    state = state.apply(state.tr.insertText("x"))
    expect(paste(state)).toBeNull()
    expect(convertPastedEmbed(state)).toBeNull()
  })

  it("follows the paragraph when content changes before it", () => {
    let state = pasted()
    state = state.apply(state.tr.insertText("ab", 1))
    expect(paste(state)).toEqual({ pos: 10, url: YT })
  })

  it("closes the prompt when the cursor leaves the paragraph or on request", () => {
    let state = pasted()
    const moved = state.apply(
      state.tr.setSelection(TextSelection.create(state.doc, 2))
    )
    expect(paste(moved)).toBeNull()
    state = state.apply(setEmbedUi(state.tr, { paste: null }))
    expect(paste(state)).toBeNull()
  })

  it("survives a whole-document replace like the ones Yjs applies for remote edits", () => {
    let state = pasted()
    const { from } = state.selection
    const tr = state.tr.replaceWith(
      0,
      state.doc.content.size,
      state.doc.content
    )
    tr.setSelection(TextSelection.create(tr.doc, from))
    state = state.apply(tr)
    expect(paste(state)).toEqual({ pos: 8, url: YT })
  })
})
