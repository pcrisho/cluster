"use client"

import { useEffect, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { useTheme } from "next-themes"
import { toast } from "sonner"
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types"
import type { PageDetail, PageTreeNode, Space, Tag } from "@/lib/know-api"
import { useBreadcrumb } from "@/lib/breadcrumb-context"
import { HeaderActions } from "@/lib/header-actions"
import { useCollabDocument } from "@/lib/collab/use-collab-document"
import { pageTitle } from "@/lib/page-title"
import { addRecentPage } from "@/lib/recent-pages"
import { PageTitleBlock } from "@/components/know/page/page-title-block"
import { PageToolbar } from "@/components/know/page/page-toolbar"
import { usePageFields } from "@/components/know/page/use-page-fields"
import { PageCommentsPanel } from "@/components/know/comments/page-comments-panel"
import { usePageComments } from "@/components/know/comments/use-page-comments"
import { useSpace } from "@/components/know/space/space-context"
import { WhiteboardCanvas } from "./whiteboard-canvas"
import type { WhiteboardExportFormat } from "./whiteboard-export"

interface WhiteboardPageCanvasProps {
  page: PageDetail
  space: Space
  pages: PageTreeNode[]
  availableTags: Tag[]
  canEdit: boolean
  onChanged: () => void
}

/**
 * A WHITEBOARD page: the page toolbar (no Markdown or versions, exports instead), the live title
 * and the board filling the rest of the screen, with the page's general comments beside it.
 */
export function WhiteboardPageCanvas({
  page,
  space,
  pages,
  availableTags,
  canEdit,
  onChanged,
}: WhiteboardPageCanvasProps) {
  const t = useTranslations("know.page")
  const tBoard = useTranslations("know.whiteboard")
  const { resolvedTheme } = useTheme()
  const { setItems: setBreadcrumb } = useBreadcrumb()
  const { refreshTree, renamePageLocal } = useSpace()
  const fields = usePageFields(page, onChanged)
  const collab = useCollabDocument({
    kind: "know.whiteboard",
    id: page.whiteboardId ?? "",
  })
  const live = collab?.synced ?? false
  const api = useRef<ExcalidrawImperativeAPI | null>(null)
  const [liveTitle, setLiveTitle] = useState<string | null>(null)
  // Reading mode is the page's own switch (toolbar), stored like a document page's.
  const [editing, setEditing] = useState(
    () =>
      typeof window === "undefined" ||
      window.sessionStorage.getItem(`know:page:edit:${page.id}`) !== "false"
  )
  const canWrite = canEdit && editing

  const commentsFeatureEnabled = Boolean(page.commentsPolicy?.featureEnabled)
  const comments = usePageComments({
    pageId: page.id,
    enabled: commentsFeatureEnabled,
    initialPolicy: page.commentsPolicy,
    onAccessRecheck: onChanged,
  })
  const policy = comments.policy ?? page.commentsPolicy ?? null
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null)
  const openCount = commentsFeatureEnabled ? comments.counts.open : 0
  const totalCount = commentsFeatureEnabled
    ? comments.counts.open + comments.counts.resolved
    : 0

  useEffect(() => {
    if (liveTitle !== null) renamePageLocal(page.id, liveTitle)
  }, [liveTitle, page.id, renamePageLocal])
  useEffect(() => {
    if (liveTitle === null) return
    const timer = setTimeout(() => void refreshTree(), 4000)
    return () => clearTimeout(timer)
  }, [liveTitle, refreshTree])

  useEffect(() => {
    const ancestors: { label: string; href?: string }[] = []
    const seen = new Set<string>()
    for (let id = page.parentId; id && !seen.has(id); ) {
      seen.add(id)
      const ancestor = pages.find((p) => p.id === id)
      if (!ancestor) break
      ancestors.unshift({
        label: pageTitle(ancestor.title),
        href: `/know/spaces/${space.id}/${ancestor.id}`,
      })
      id = ancestor.parentId
    }
    setBreadcrumb([
      { label: "Know", href: "/know" },
      { label: t("spaces"), href: "/know" },
      { label: space.name, href: `/know/spaces/${space.id}` },
      ...ancestors,
      { label: pageTitle(liveTitle ?? page.title) },
    ])
  }, [page.parentId, page.title, pages, space, liveTitle, setBreadcrumb, t])

  useEffect(() => {
    addRecentPage({
      id: page.id,
      title: pageTitle(page.title),
      spaceId: space.id,
      spaceName: space.name,
    })
  }, [page.id, page.title, space.id, space.name])

  const exportBoard = async (format: WhiteboardExportFormat) => {
    if (!api.current) return
    try {
      const { exportWhiteboard } = await import("./whiteboard-export")
      await exportWhiteboard(
        api.current,
        format,
        pageTitle(liveTitle ?? page.title),
        resolvedTheme === "dark"
      )
    } catch {
      toast.error(tBoard("exportFailed"))
    }
  }

  return (
    <>
      <HeaderActions>
        <PageToolbar
          page={fields.draft}
          pageTree={pages}
          availableTags={availableTags}
          canEdit={canEdit}
          collab={collab}
          savingState={fields.state}
          onToggleEdit={() => setEditing((v) => !v)}
          onStatusChange={fields.setStatus}
          onParentChange={(parentId) => void fields.setParent(parentId)}
          onTagsChange={fields.setTags}
          onCommentsEnabledChange={fields.setCommentsEnabled}
          showCommentsButton={
            commentsFeatureEnabled &&
            (Boolean(policy?.canComment) || totalCount > 0)
          }
          commentsOpen={commentsOpen}
          openCommentsCount={openCount}
          totalCommentsCount={totalCount}
          onToggleComments={() => setCommentsOpen((v) => !v)}
          onExportWhiteboard={(format) => void exportBoard(format)}
          onChanged={onChanged}
        />
      </HeaderActions>
      <div className="flex h-[calc(100svh-var(--header-height))] min-w-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="px-6 pt-4 pb-2 md:px-10">
            <PageTitleBlock
              page={fields.draft}
              collab={collab}
              live={live}
              titleEditable={canWrite && collab?.status === "connected"}
              canChangeIcon={canWrite}
              onTitleChange={setLiveTitle}
              onIconChange={fields.setIcon}
              onIconRemove={fields.removeIcon}
            />
          </div>
          <div className="min-h-0 flex-1 border-t">
            {page.whiteboardId && (
              <WhiteboardCanvas
                key={collab?.generation ?? 0}
                boardId={page.whiteboardId}
                collab={collab}
                canWrite={canWrite}
                onApi={(ready) => {
                  api.current = ready
                }}
              />
            )}
          </div>
        </div>
        {commentsFeatureEnabled && (
          <PageCommentsPanel
            open={commentsOpen}
            onOpenChange={setCommentsOpen}
            pageId={page.id}
            spaceId={space.id}
            threads={comments.threads}
            counts={comments.counts}
            policy={policy}
            filter={comments.filter}
            onFilterChange={comments.setFilter}
            isLoading={comments.isLoading}
            activeThreadId={activeThreadId}
            onSelectThread={setActiveThreadId}
            onHoverThread={() => {}}
            onJumpToAnchor={() => {}}
            orphanedIds={new Set()}
            pendingAnchor={null}
            onClearPendingAnchor={() => {}}
            onCreateThread={comments.createThread}
            onCreateReply={async (threadId, payload) =>
              Boolean(await comments.createReply(threadId, payload))
            }
            onEditComment={async (commentId, payload) =>
              Boolean(await comments.editComment(commentId, payload))
            }
            onResolveThread={async (threadId, resolved) =>
              Boolean(await comments.resolveThread(threadId, resolved))
            }
            onDeleteComment={async (commentId) =>
              comments.deleteComment(commentId)
            }
            onToggleReaction={(commentId, emoji) =>
              void comments.toggleReaction(commentId, emoji)
            }
          />
        )}
      </div>
    </>
  )
}
