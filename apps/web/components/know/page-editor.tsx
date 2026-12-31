"use client"

import { memo, useCallback, useMemo, type MutableRefObject } from "react"
import { useRouter } from "next/navigation"
import type { HocuspocusProvider } from "@hocuspocus/provider"
import type { Editor } from "@tiptap/react"
import type * as Y from "yjs"

import { CollaborativeEditor } from "@/components/shared/rich-text-editor/CollaborativeEditor"
import type { CommentHighlightItem } from "@/components/shared/rich-text-editor/comment-highlight-extension"
import { useKnowUploads } from "@/components/know/use-know-uploads"
import { markAutoOpen } from "@/components/know/whiteboard/auto-open"
import { WhiteboardBlock } from "@/components/know/whiteboard/whiteboard-extension"
import type { CapturedAnchor } from "@/lib/rich-text/comment-anchor"
import { knowApi } from "@/lib/know-api"
import { toast } from "sonner"
import { getErrorMessage } from "@/lib/api"
import { useTranslations } from "next-intl"

export interface PageEditorProps {
  ydoc: Y.Doc
  provider: HocuspocusProvider
  editable: boolean
  /**
   * The editor routes:
   *   - paste / drop images  → compressed, then `POST /pages/:id/images`
   *   - paste / drop files   → `POST /pages/:id/documents`
   *   - in-body page creation → `POST /spaces/:spaceId/pages`
   *   - mentions (read-only)  → `GET /pages/search`
   */
  pageId: string
  /** Space context for in-body page creation via `[[Title]]`. */
  spaceId: string
  spaceName?: string
  /** Called after a page is created inline via `[[Title]]`. */
  onPageCreated?: () => void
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
 * KNOW page-body editor: the live document (Yjs, via the collab service) plus the page's upload
 * and page-creation hooks. Images go through `POST /pages/:id/images`, document attachments
 * through the transversal `documents` module.
 */
export const PageEditor = memo(function PageEditor({
  ydoc,
  provider,
  editable,
  pageId,
  spaceId,
  spaceName,
  onPageCreated,
  commentHighlights,
  activeCommentThreadId,
  hoveredCommentThreadId,
  canComment,
  onSelectCommentThread,
  onCommentSelection,
  onOrphanedCommentIdsChange,
  editorRef,
}: PageEditorProps) {
  const t = useTranslations("know.editor")
  const tBoard = useTranslations("know.whiteboard")
  const router = useRouter()

  const { onImageUpload, onFileUpload, fileGroups } = useKnowUploads({
    kind: "page",
    id: pageId,
  })

  const handleCreatePage = useCallback(
    async (title: string) => {
      try {
        const created = await knowApi.createPage(spaceId, {
          title,
          parentId: pageId,
          status: "DRAFT",
        })
        const page = created.data
        toast(t("pageCreated"), {
          description: page.title,
          action: {
            label: t("open"),
            onClick: () => router.push(`/know/spaces/${spaceId}/${page.id}`),
          },
        })
        onPageCreated?.()
        return {
          id: page.id,
          title: page.title,
          spaceId,
          spaceName: spaceName ?? "",
        }
      } catch (err) {
        toast.error(
          err instanceof Error ? getErrorMessage(err) : t("createFailed")
        )
        return null
      }
    },
    [router, spaceId, pageId, spaceName, onPageCreated, t]
  )

  // `/excalidraw`, `/pizarra`, `/board`: the board is created first, then its block is inserted and opens.
  const whiteboard = useMemo(
    () => ({
      node: WhiteboardBlock,
      create: async () => {
        try {
          const { data } = await knowApi.createWhiteboard(pageId)
          markAutoOpen(data.id)
          return data.id
        } catch (err) {
          toast.error(
            err instanceof Error ? getErrorMessage(err) : tBoard("createFailed")
          )
          return null
        }
      },
    }),
    [pageId, tBoard]
  )

  return (
    <CollaborativeEditor
      whiteboard={whiteboard}
      ydoc={ydoc}
      provider={provider}
      editable={editable}
      onImageUpload={onImageUpload}
      onFileUpload={onFileUpload}
      fileGroups={fileGroups}
      onCreatePage={handleCreatePage}
      commentHighlights={commentHighlights}
      activeCommentThreadId={activeCommentThreadId}
      hoveredCommentThreadId={hoveredCommentThreadId}
      canComment={canComment}
      onSelectCommentThread={onSelectCommentThread}
      onCommentSelection={onCommentSelection}
      onOrphanedCommentIdsChange={onOrphanedCommentIdsChange}
      editorRef={editorRef}
    />
  )
})
