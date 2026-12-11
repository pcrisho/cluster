"use client"

import { useEffect, useMemo, useRef, type MutableRefObject } from "react"
import type { HocuspocusProvider } from "@hocuspocus/provider"
import Collaboration from "@tiptap/extension-collaboration"
import CollaborationCaret from "@tiptap/extension-collaboration-caret"
import { EditorContent, useEditor, type Editor } from "@tiptap/react"
import type * as Y from "yjs"

import { BubbleToolbar } from "@/components/shared/rich-text-editor/BubbleToolbar"
import {
  CommentHighlightExtension,
  commentHighlightPluginKey,
  type CommentHighlightItem,
} from "@/components/shared/rich-text-editor/comment-highlight-extension"
import { EditorDragHandle } from "@/components/shared/rich-text-editor/EditorDragHandle"
import { EmbedPastePrompt } from "@/components/shared/rich-text-editor/EmbedPastePrompt"
import { EmbedUrlDialog } from "@/components/shared/rich-text-editor/EmbedUrlDialog"
import { TableToolbar } from "@/components/shared/rich-text-editor/TableToolbar"
import { EDITOR_PROPS } from "@/components/shared/rich-text-editor/RichTextEditor"
import {
  useEditorExtensions,
  type EditorCallbacks,
} from "@/components/shared/rich-text-editor/use-editor-extensions"
import {
  captureAnchorFromEditor,
  type CapturedAnchor,
} from "@/lib/rich-text/comment-anchor"

export interface CollaborativeEditorProps extends EditorCallbacks {
  ydoc: Y.Doc
  provider: HocuspocusProvider
  /** False while read-only or offline. */
  editable: boolean
  placeholder?: string
  className?: string
  /** Open anchored comment threads to decorate inline without mutating Yjs. */
  commentHighlights?: CommentHighlightItem[]
  activeCommentThreadId?: string | null
  hoveredCommentThreadId?: string | null
  canComment?: boolean
  onSelectCommentThread?: (threadId: string) => void
  onCommentSelection?: (anchor: CapturedAnchor) => void
  onOrphanedCommentIdsChange?: (orphanedIds: string[]) => void
  editorRef?: MutableRefObject<Editor | null>
}

/**
 * The page body as a live Yjs fragment (`body`). The document comes from the server, so there is
 * no `content` and no `onChange`; a new `ydoc` or `provider` (see `generation`) rebuilds the editor.
 */
export function CollaborativeEditor({
  ydoc,
  provider,
  editable,
  placeholder,
  className,
  commentHighlights,
  activeCommentThreadId,
  hoveredCommentThreadId,
  canComment,
  onSelectCommentThread,
  onCommentSelection,
  onOrphanedCommentIdsChange,
  editorRef,
  ...callbacks
}: CollaborativeEditorProps) {
  const selectThreadRef = useRef(onSelectCommentThread)
  const orphanedRef = useRef(onOrphanedCommentIdsChange)
  useEffect(() => {
    selectThreadRef.current = onSelectCommentThread
    orphanedRef.current = onOrphanedCommentIdsChange
  }, [onSelectCommentThread, onOrphanedCommentIdsChange])

  // The server overwrites `user` in awareness with the identity it authenticated.
  const live = useMemo(
    () => [
      Collaboration.configure({ document: ydoc, field: "body" }),
      CollaborationCaret.configure({ provider, user: { name: "", color: "" } }),
      // Refs are read only inside ProseMirror event callbacks, never during render.
      // eslint-disable-next-line react-hooks/refs
      CommentHighlightExtension.configure({
        onSelectThread: (id) => selectThreadRef.current?.(id),
        onOrphanedChange: (ids) => orphanedRef.current?.(ids),
      }),
    ],
    [ydoc, provider]
  )
  const extensions = useEditorExtensions({
    ...callbacks,
    placeholder,
    extra: live,
    collaborative: true,
  })

  const editor = useEditor(
    {
      extensions,
      editable,
      immediatelyRender: false,
      editorProps: EDITOR_PROPS,
    },
    [extensions]
  )

  useEffect(() => {
    if (!editorRef) return
    editorRef.current = editor
    return () => {
      if (editorRef.current === editor) editorRef.current = null
    }
  }, [editor, editorRef])

  // `editable` is not re-applied from the options after creation.
  useEffect(() => {
    editor?.setEditable(editable, false)
  }, [editor, editable])

  // Push inline comment highlight metadata into ProseMirror without creating document history.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return
    const tr = editor.state.tr.setMeta(commentHighlightPluginKey, {
      threads: commentHighlights ?? [],
      activeThreadId: activeCommentThreadId ?? null,
      hoveredThreadId: hoveredCommentThreadId ?? null,
    })
    editor.view.dispatch(tr)
  }, [editor, commentHighlights, activeCommentThreadId, hoveredCommentThreadId])

  const handleBubbleComment =
    canComment && onCommentSelection && editor
      ? () => {
          const anchor = captureAnchorFromEditor(editor)
          if (anchor) onCommentSelection(anchor)
        }
      : undefined

  return (
    <>
      <EditorContent editor={editor} className={className ?? "w-full"} />
      {editor && (
        <BubbleToolbar
          editor={editor}
          onCommentSelection={handleBubbleComment}
        />
      )}
      {editor && <TableToolbar editor={editor} />}
      {editor && <EditorDragHandle editor={editor} />}
      {editor && <EmbedUrlDialog editor={editor} />}
      {editor && <EmbedPastePrompt editor={editor} />}
    </>
  )
}
