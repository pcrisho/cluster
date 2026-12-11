"use client"

import type { Editor, Range } from "@tiptap/core"
import { ReactNodeViewRenderer, ReactRenderer } from "@tiptap/react"
import { Suggestion, type SuggestionProps } from "@tiptap/suggestion"
import { PluginKey } from "@tiptap/pm/state"
import { PageMentionNode } from "@cluster/editor-schema"

import { pageMentionsApi } from "@/lib/documents/api"
import {
  createSuggestionPopup,
  type SuggestionPopup,
} from "@/lib/rich-text/suggestion-popup"
import {
  MentionList,
  type MentionListRef,
  type PageMentionItem,
} from "@/components/shared/rich-text-editor/MentionList"
import { PageMentionView } from "@/components/shared/rich-text-editor/PageMentionView"

const PAGE_MENTION_AT_KEY = new PluginKey("pageMentionAt")
const PAGE_MENTION_WIKI_KEY = new PluginKey("pageMentionWiki")

export type CreatedPageResult = {
  id: string
  title: string
  spaceId: string
  spaceName: string
}

interface PageMentionOptions {
  /** False outside KNOW (or when KNOW is disabled): no search/resolve plugins, chips stay inert. */
  enabled?: boolean
  /** Restrict search results to PUBLISHED pages (used in GROW lessons). */
  publishedOnly?: boolean
  /** Open linked pages in a new browser tab instead of navigating in place (used in GROW). */
  openInNewTab?: boolean
  /** Optional inline page-creation callback offered at the bottom of the picker. */
  onCreatePage?: (proposedTitle: string) => Promise<CreatedPageResult | null>
}

function renderMentionPopup() {
  let component: ReactRenderer<MentionListRef> | null = null
  let popup: SuggestionPopup | null = null
  let dismissed = false

  return {
    onStart: (props: SuggestionProps<PageMentionItem>) => {
      dismissed = false
      component = new ReactRenderer(MentionList, {
        props,
        editor: props.editor,
      })
      popup = createSuggestionPopup()
      popup.show(component.element, () => props.clientRect?.() ?? null)
    },
    onUpdate: (props: SuggestionProps<PageMentionItem>) => {
      component?.updateProps(props)
      if (!dismissed) popup?.update(() => props.clientRect?.() ?? null)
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

/**
 * View layer of the shared `pageMention` node:
 *   - Renders an interactive React chip (`PageMentionView`) with live titles and direct-click nav.
 *   - Opens a unified search + inline-create picker on `@` and `[[` (both supporting spaces).
 */
export const PageMention = PageMentionNode.extend<PageMentionOptions>({
  addOptions() {
    return {
      enabled: true,
      publishedOnly: false,
      openInNewTab: false,
      onCreatePage: undefined,
    }
  },

  addNodeView() {
    return ReactNodeViewRenderer(PageMentionView)
  },

  addProseMirrorPlugins() {
    if (this.options.enabled === false) return []
    const { onCreatePage, publishedOnly } = this.options

    const buildSuggestion = (char: string, pluginKey: PluginKey) =>
      Suggestion<PageMentionItem>({
        editor: this.editor,
        pluginKey,
        char,
        allowSpaces: true,
        startOfLine: false,
        allow: ({ state, range }) =>
          state.doc.resolve(range.from).parent.type.name !== "codeBlock",
        items: async ({ query }) => {
          const trimmed = query.trim()
          const result: PageMentionItem[] = []
          try {
            const res = await pageMentionsApi.search(trimmed, {
              limit: 8,
              publishedOnly,
            })
            for (const page of res.data) {
              result.push({ kind: "page", page })
            }
          } catch (err) {
            console.error("page-mention search failed", err)
          }
          if (onCreatePage && trimmed.length > 0) {
            result.push({ kind: "create", title: trimmed })
          }
          return result
        },
        render: renderMentionPopup,
        command: ({
          editor,
          range,
          props,
        }: {
          editor: Editor
          range: Range
          props: PageMentionItem
        }) => {
          if (props.kind === "page") {
            editor
              .chain()
              .focus()
              .deleteRange(range)
              .insertContent([
                {
                  type: "pageMention",
                  attrs: {
                    id: props.page.id,
                    label: props.page.title,
                    spaceId: props.page.spaceId,
                    spaceName: props.page.spaceName,
                    archived: props.page.archived,
                  },
                },
                { type: "text", text: " " },
              ])
              .run()
            return
          }

          if (!onCreatePage) return
          const insertAt = range.from
          editor.chain().focus().deleteRange(range).run()
          void onCreatePage(props.title).then((created) => {
            if (!created || editor.isDestroyed) return
            const pos = Math.min(insertAt, editor.state.doc.content.size)
            editor
              .chain()
              .focus()
              .insertContentAt(pos, [
                {
                  type: "pageMention",
                  attrs: {
                    id: created.id,
                    label: created.title,
                    spaceId: created.spaceId,
                    spaceName: created.spaceName,
                    archived: false,
                  },
                },
                { type: "text", text: " " },
              ])
              .run()
          })
        },
      })

    return [
      buildSuggestion("@", PAGE_MENTION_AT_KEY),
      buildSuggestion("[[", PAGE_MENTION_WIKI_KEY),
    ]
  },
})
