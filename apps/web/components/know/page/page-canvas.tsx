"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import type { Editor } from "@tiptap/react"

import {
  type PageDetail,
  type PageTreeNode,
  type Space,
  type Tag,
} from "@/lib/know-api"
import { useBreadcrumb } from "@/lib/breadcrumb-context"
import { HeaderActions } from "@/lib/header-actions"
import { useCollabDocument } from "@/lib/collab/use-collab-document"
import { renderPageContent } from "@/lib/know-utils"
import { pageTitle } from "@/lib/page-title"
import { addRecentPage } from "@/lib/recent-pages"
import { serializeRichText } from "@/lib/rich-text/content"
import type { CapturedAnchor } from "@/lib/rich-text/comment-anchor"
import { PageEditor } from "@/components/know/page-editor"
import { PageBacklinks } from "@/components/know/page/page-backlinks"
import { MoveVisibilityConfirmDialog } from "@/components/know/page/move-visibility-confirm-dialog"
import { PageToc, extractToc } from "@/components/know/page-toc"
import { PageTitleBlock } from "@/components/know/page/page-title-block"
import { PageToolbar } from "@/components/know/page/page-toolbar"
import { usePageFields } from "@/components/know/page/use-page-fields"
import { PageCommentsPanel } from "@/components/know/comments/page-comments-panel"
import { SelectionCommentTrigger } from "@/components/know/comments/selection-comment-trigger"
import { usePageComments } from "@/components/know/comments/use-page-comments"
import {
  detectInheritanceChange,
  type InheritanceChange,
} from "@/lib/page-access-move"
import { useSpace } from "@/components/know/space/space-context"
import { ContentSection } from "@/components/know/content/content-section"
import { filesOf } from "@/components/know/content/content-rows"
import { useCreatePage } from "@/components/know/use-create-page"
import { useTranslations } from "next-intl"

interface PageCanvasProps {
  page: PageDetail
  space: Space
  pages: PageTreeNode[]
  availableTags: Tag[]
  canEdit: boolean
  /** The page or the tree changed: fetch them again. */
  onChanged: () => void
}

/** One page: toolbar (in the app header), title and body (live when collab is up), table of contents, files and comments. */
export function PageCanvas({
  page,
  space,
  pages,
  availableTags,
  canEdit,
  onChanged,
}: PageCanvasProps) {
  const t = useTranslations("know.page")
  const searchParams = useSearchParams()
  const { setItems: setBreadcrumb } = useBreadcrumb()
  const { refreshTree, renamePageLocal, files, refreshFiles } = useSpace()
  const { create, isCreating } = useCreatePage(space.id, refreshTree)
  const fields = usePageFields(page, onChanged)
  const [pendingParent, setPendingParent] = useState<{
    parentId: string | null
    change: InheritanceChange
  } | null>(null)

  const articleRef = useRef<HTMLElement | null>(null)
  const editorRef = useRef<Editor | null>(null)

  const handleParentChange = (parentId: string | null) => {
    const change = detectInheritanceChange(pages, page.id, parentId)
    if (change) {
      setPendingParent({ parentId, change })
      return
    }
    void fields.setParent(parentId)
  }

  // Read in the lazy initializer so the mode survives a refresh without an effect.
  const [isEditing, setIsEditing] = useState(() => {
    if (typeof window === "undefined") return true
    return (
      window.sessionStorage.getItem(`know:page:edit:${page.id}`) !== "false"
    )
  })
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => {
    queueMicrotask(() => setHydrated(true))
  }, [])
  const editing = hydrated && canEdit && isEditing

  // Title and body live in the collab document; `page` is the REST copy for the first paint,
  // the table of contents and the fallback when collab is unreachable.
  const collab = useCollabDocument({ kind: "know.page", id: page.id })
  const live = collab?.synced ?? false
  const canType = editing && collab?.status === "connected"
  const [liveTitle, setLiveTitle] = useState<string | null>(null)

  // Comments state & realtime sync
  const commentsFeatureEnabled = Boolean(page.commentsPolicy?.featureEnabled)
  const comments = usePageComments({
    pageId: page.id,
    enabled: commentsFeatureEnabled,
    initialPolicy: page.commentsPolicy,
    onAccessRecheck: onChanged,
  })

  const effectivePolicy = comments.policy ?? page.commentsPolicy ?? null
  const canComment = Boolean(effectivePolicy?.canComment)
  const openCommentsCount = commentsFeatureEnabled
    ? Math.max(comments.counts.open, 0)
    : 0
  const totalCommentsCount = commentsFeatureEnabled
    ? comments.counts.open + comments.counts.resolved
    : 0
  const initialTotalCount =
    page._count.comments ?? page._count.openComments ?? 0
  const showCommentsButton =
    commentsFeatureEnabled &&
    (canComment || totalCommentsCount > 0 || initialTotalCount > 0)

  const [commentsOpen, setCommentsOpen] = useState(false)
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null)
  const [hoveredThreadId, setHoveredThreadId] = useState<string | null>(null)
  const [pendingAnchor, setPendingAnchor] = useState<CapturedAnchor | null>(
    null
  )
  const [orphanedIdsList, setOrphanedIdsList] = useState<string[]>([])
  const orphanedIds = useMemo(() => new Set(orphanedIdsList), [orphanedIdsList])

  const jumpToAnchor = useCallback((threadId: string) => {
    const container = articleRef.current
    if (!container) return
    const el = container.querySelector<HTMLElement>(
      `[data-comment-thread-id="${CSS.escape(threadId)}"]`
    )
    el?.scrollIntoView({ behavior: "smooth", block: "center" })
  }, [])

  // Deep-link `?comment=<threadId>` opens the panel and selects the thread (switching filter if resolved).
  const deepLinkedComment = searchParams.get("comment")
  const handledDeepLinkRef = useRef<string | null>(null)
  useEffect(() => {
    if (!deepLinkedComment || !commentsFeatureEnabled) return
    if (handledDeepLinkRef.current === deepLinkedComment) return
    handledDeepLinkRef.current = deepLinkedComment
    queueMicrotask(() => {
      setCommentsOpen(true)
      setActiveThreadId(deepLinkedComment)
    })
  }, [deepLinkedComment, commentsFeatureEnabled])

  useEffect(() => {
    if (!activeThreadId || !commentsOpen || comments.isLoading) return
    if (comments.threads.some((th) => th.id === activeThreadId)) return
    if (comments.filter !== "all") {
      comments.setFilter("all")
    }
  }, [activeThreadId, commentsOpen, comments])

  const openHighlights = useMemo(
    () =>
      commentsFeatureEnabled
        ? comments.threads
            .filter((th) => !th.resolvedAt && th.anchor !== null)
            .map((th) => ({ id: th.id, anchor: th.anchor! }))
        : [],
    [commentsFeatureEnabled, comments.threads]
  )

  const handleSelectThreadFromEditor = useCallback((threadId: string) => {
    setCommentsOpen(true)
    setActiveThreadId(threadId)
  }, [])

  const handleCommentSelection = useCallback((anchor: CapturedAnchor) => {
    setPendingAnchor(anchor)
    setActiveThreadId(null)
    setCommentsOpen(true)
  }, [])

  // Collab reports a demotion or promotion while the page is open; `myRole` on the REST copy,
  // which decides the edit controls, only catches up if the page is fetched again.
  const seenMode = useRef(collab?.mode)
  useEffect(() => {
    if (seenMode.current === collab?.mode) return
    seenMode.current = collab?.mode
    if (live) queueMicrotask(onChanged)
  }, [collab?.mode, live, onChanged])

  // The tree shows the typed title at once; a few seconds after typing stops it reads the saved copy.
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

  const tocItems = extractToc(serializeRichText(page.content))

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
          onToggleEdit={() => setIsEditing((v) => !v)}
          onStatusChange={fields.setStatus}
          onParentChange={handleParentChange}
          onTagsChange={fields.setTags}
          onCommentsEnabledChange={fields.setCommentsEnabled}
          showCommentsButton={showCommentsButton}
          commentsOpen={commentsOpen}
          openCommentsCount={openCommentsCount}
          totalCommentsCount={totalCommentsCount}
          onToggleComments={() => setCommentsOpen((v) => !v)}
          onChanged={onChanged}
        />
      </HeaderActions>
      <div className="flex min-w-0 flex-1 items-start">
        <div className="min-w-0 flex-1">
          <div className="mx-auto w-full max-w-3xl space-y-6 px-6 pt-6 pb-6 md:px-10">
            <PageTitleBlock
              page={fields.draft}
              collab={collab}
              live={live}
              titleEditable={!!canType}
              canChangeIcon={editing}
              onTitleChange={setLiveTitle}
              onIconChange={fields.setIcon}
              onIconRemove={fields.removeIcon}
            />

            <article ref={articleRef} className="min-w-0">
              {live && collab ? (
                <PageEditor
                  key={collab.generation}
                  ydoc={collab.ydoc}
                  provider={collab.provider}
                  editable={!!canType}
                  pageId={page.id}
                  spaceId={space.id}
                  spaceName={space.name}
                  onPageCreated={onChanged}
                  commentHighlights={openHighlights}
                  activeCommentThreadId={activeThreadId}
                  hoveredCommentThreadId={hoveredThreadId}
                  canComment={canComment}
                  onSelectCommentThread={handleSelectThreadFromEditor}
                  onCommentSelection={handleCommentSelection}
                  onOrphanedCommentIdsChange={setOrphanedIdsList}
                  editorRef={editorRef}
                />
              ) : (
                <div
                  className="prose prose-base max-w-none break-words prose-headings:scroll-mt-20 prose-headings:font-semibold prose-h1:text-3xl prose-h1:tracking-tight prose-h2:text-2xl prose-h2:tracking-tight prose-h3:text-xl"
                  dangerouslySetInnerHTML={{
                    __html: renderPageContent(serializeRichText(page.content)),
                  }}
                />
              )}
            </article>

            <SelectionCommentTrigger
              containerRef={articleRef}
              editorRef={editorRef}
              enabled={canComment && !canType}
              onComment={handleCommentSelection}
            />

            {tocItems.length > 0 && <PageToc items={tocItems} />}
          </div>

          <div className="mx-auto w-full max-w-3xl space-y-8 px-6 pb-6 md:px-10 md:pb-10">
            <ContentSection
              spaceId={space.id}
              owner={{ kind: "page", id: page.id }}
              childPages={pages.filter((p) => p.parentId === page.id)}
              files={filesOf(files, { kind: "page", id: page.id })}
              canWriteFiles={canEdit}
              onCreatePage={
                canEdit && !isCreating ? () => void create(page.id) : undefined
              }
              onFilesChanged={() => void refreshFiles()}
            />
            <PageBacklinks pageId={page.id} currentSpaceId={space.id} />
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
            policy={effectivePolicy}
            filter={comments.filter}
            onFilterChange={comments.setFilter}
            isLoading={comments.isLoading}
            activeThreadId={activeThreadId}
            onSelectThread={setActiveThreadId}
            onHoverThread={setHoveredThreadId}
            onJumpToAnchor={jumpToAnchor}
            orphanedIds={orphanedIds}
            pendingAnchor={pendingAnchor}
            onClearPendingAnchor={() => setPendingAnchor(null)}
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
      <MoveVisibilityConfirmDialog
        open={pendingParent !== null}
        pageName={liveTitle ?? page.title}
        targetName={
          pendingParent?.parentId
            ? (pages.find((p) => p.id === pendingParent.parentId)?.title ??
              null)
            : null
        }
        change={pendingParent?.change ?? null}
        onCancel={() => setPendingParent(null)}
        onConfirm={() => {
          if (!pendingParent) return
          const next = pendingParent.parentId
          setPendingParent(null)
          void fields.setParent(next)
        }}
      />
    </>
  )
}
