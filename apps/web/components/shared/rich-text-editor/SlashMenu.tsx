"use client"

import { Extension } from "@tiptap/core"
import { PluginKey } from "@tiptap/pm/state"
import { ReactRenderer } from "@tiptap/react"
import { Suggestion, type SuggestionProps } from "@tiptap/suggestion"

import {
  SlashMenuList,
  type SlashMenuListRef,
} from "@/components/shared/rich-text-editor/SlashMenuList"
import { filterSlashItems } from "@/lib/rich-text/slash-filter"
import {
  createSuggestionPopup,
  type SuggestionPopup,
  type SuggestionRect,
} from "@/lib/rich-text/suggestion-popup"
import {
  getSlashItems,
  type FileUploadHandler,
  type ImageUploadHandler,
  type SlashItem,
  type VideoUploadHandler,
  type WhiteboardCreateHandler,
} from "@/lib/rich-text/slash-items"
import type { FileGroup } from "@/lib/documents/file-types"

export interface SlashCommandOptions {
  /** Shows the "File" item and receives the chosen file. */
  onFileUpload?: FileUploadHandler
  /** The code file groups that item accepts besides documents. */
  fileGroups?: readonly FileGroup[]
  /** Shows the "Image" item and receives the chosen image. */
  onImageUpload?: ImageUploadHandler
  /** Shows the "Subpage" item when the host can create pages inline. */
  canCreatePage?: boolean
  /** Shows the "Link to page" item when page mentions are enabled. */
  pageMentions?: boolean
  /** Shows the "Whiteboard" item (KNOW pages) and creates the board it embeds. */
  onCreateWhiteboard?: WhiteboardCreateHandler
  /** Shows the "Video" item (GROW lessons) and uploads the video it inserts. */
  onUploadVideo?: VideoUploadHandler
}

// Own key: `pageMention` also runs a Suggestion, and two plugins with the
// same key make ProseMirror reject the editor.
const SLASH_PLUGIN_KEY = new PluginKey("slashCommand")

/** The `/` command menu. */
export const SlashCommand = Extension.create<SlashCommandOptions>({
  name: "slashCommand",

  addOptions() {
    return {}
  },

  addProseMirrorPlugins() {
    const {
      onFileUpload,
      fileGroups,
      onImageUpload,
      canCreatePage,
      pageMentions,
      onCreateWhiteboard,
      onUploadVideo,
    } = this.options
    return [
      Suggestion<SlashItem>({
        editor: this.editor,
        pluginKey: SLASH_PLUGIN_KEY,
        char: "/",
        startOfLine: false,
        allow: ({ state, range }) =>
          state.doc.resolve(range.from).parent.type.name !== "codeBlock",
        // Built on every keystroke so the titles follow the current language.
        items: ({ query }) =>
          filterSlashItems(
            getSlashItems({
              onFileUpload,
              fileGroups,
              onImageUpload,
              canCreatePage,
              pageMentions,
              onCreateWhiteboard,
              onUploadVideo,
            }),
            query
          ),
        command: ({ editor, range, props }) => props.command({ editor, range }),
        render: renderSlashMenu,
      }),
    ]
  },
})

function rectOf(props: SuggestionProps<SlashItem>): SuggestionRect {
  return () => props.clientRect?.() ?? null
}

function renderSlashMenu() {
  let component: ReactRenderer<SlashMenuListRef> | null = null
  let popup: SuggestionPopup | null = null
  // Escape hides the menu until this trigger ends; keys then reach the editor.
  let dismissed = false

  return {
    onStart: (props: SuggestionProps<SlashItem>) => {
      dismissed = false
      component = new ReactRenderer(SlashMenuList, {
        props,
        editor: props.editor,
      })
      popup = createSuggestionPopup()
      popup.show(component.element, rectOf(props))
    },
    onUpdate: (props: SuggestionProps<SlashItem>) => {
      component?.updateProps(props)
      if (!dismissed) popup?.update(rectOf(props))
    },
    onKeyDown: (props: { event: KeyboardEvent }) => {
      if (dismissed) return false
      if (props.event.key === "Escape") {
        dismissed = true
        popup?.hide()
        return true
      }
      return component?.ref?.onKeyDown(props) ?? false
    },
    onExit: () => {
      popup?.destroy()
      component?.destroy()
      popup = null
      component = null
    },
  }
}
