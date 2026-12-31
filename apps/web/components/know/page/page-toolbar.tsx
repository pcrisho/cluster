"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import {
  ArchiveIcon,
  DownloadIcon,
  EyeIcon,
  FileImageIcon,
  FileJsonIcon,
  HistoryIcon,
  ImageIcon,
  LockIcon,
  MessageSquareIcon,
  PencilIcon,
  Share2Icon,
  MoreHorizontalIcon,
  SaveIcon,
  Trash2Icon,
} from "lucide-react"
import { toast } from "sonner"

import { ApiError, getErrorMessage } from "@/lib/api"
import {
  knowApi,
  type PageDetail,
  type PageStatus,
  type PageTreeNode,
  type Tag,
} from "@/lib/know-api"
import type { CollabSnapshot } from "@/lib/collab/collab-session"
import type { SavingState } from "@/lib/use-entity-autosave"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ShareSpaceDialog } from "@/components/know/share-space-dialog"
import { SharePageDialog } from "@/components/know/page/share-page-dialog"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { pageTitle } from "@/lib/page-title"
import { useSpace } from "@/components/know/space/space-context"
import { PageStatusControl } from "@/components/know/page/page-status-control"
import { PageDetailsPopover } from "@/components/know/page/page-details-popover"
import { PageVersionsSheet } from "@/components/know/page/page-versions-sheet"
import { VersionLabelDialog } from "@/components/know/page/version-label-dialog"
import { SyncStatus } from "@/components/shared/collab/sync-status"
import { PresenceAvatars } from "@/components/shared/collab/presence-avatars"
import { useTranslations } from "next-intl"

interface PageToolbarProps {
  page: PageDetail
  pageTree: PageTreeNode[]
  availableTags: Tag[]
  canEdit: boolean
  collab: CollabSnapshot | null
  savingState: SavingState
  onToggleEdit: () => void
  onStatusChange: (status: PageStatus) => void
  onParentChange: (parentId: string | null) => void
  onTagsChange: (tagIds: string[]) => void
  onCommentsEnabledChange?: (enabled: boolean) => void
  showCommentsButton?: boolean
  commentsOpen?: boolean
  openCommentsCount?: number
  totalCommentsCount?: number
  onToggleComments?: () => void
  /** WHITEBOARD pages: download the board (they have no Markdown or versions). */
  onExportWhiteboard?: (format: "png" | "svg" | "excalidraw") => void
  /** The page or the tree changed: fetch them again. */
  onChanged: () => void
}

function download(filename: string, text: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/markdown;charset=utf-8" })
  )
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

/** Who is here, what is being saved, and everything that is not the text of the page. */
export function PageToolbar({
  page,
  pageTree,
  availableTags,
  canEdit,
  collab,
  savingState,
  onToggleEdit,
  onStatusChange,
  onParentChange,
  onTagsChange,
  onCommentsEnabledChange,
  showCommentsButton = false,
  commentsOpen = false,
  openCommentsCount = 0,
  totalCommentsCount = 0,
  onToggleComments,
  onExportWhiteboard,
  onChanged,
}: PageToolbarProps) {
  const isWhiteboard = page.kind === "WHITEBOARD"
  const tBoard = useTranslations("know.whiteboard")
  const ts = useTranslations("know.status")
  const tc = useTranslations("common")
  const t = useTranslations("know.page")
  const tComments = useTranslations("know.comments")
  const router = useRouter()
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [savingVersion, setSavingVersion] = useState(false)
  const [versionLabels, setVersionLabels] = useState<(string | null)[] | null>(
    null
  )
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [pageAccessOpen, setPageAccessOpen] = useState(false)
  const { space, canManage, refresh, files } = useSpace()
  const isRestricted = Boolean(page.restricted || page.inheritedRestricted)
  const nearestAncestor = page.inheritedFrom?.[page.inheritedFrom.length - 1]
  const restrictionLabel = page.restricted
    ? t("restrictedBadge")
    : nearestAncestor
      ? t("inheritedRestrictedBadge", {
          name: pageTitle(nearestAncestor.title),
        })
      : t("restrictedBadge")
  const fileCount = files.filter((f) => f.pageId === page.id).length
  const editKey = `know:page:edit:${page.id}`
  // Same default and storage as the canvas, which reads the key on its own.
  const [editing, setEditing] = useState(
    () =>
      typeof window === "undefined" ||
      window.sessionStorage.getItem(editKey) !== "false"
  )
  const toggleEdit = () => {
    window.sessionStorage.setItem(editKey, String(!editing))
    setEditing(!editing)
    onToggleEdit()
  }

  const openSaveVersion = () => {
    setVersionLabels(null)
    setSavingVersion(true)
    // Only for the suggested names: without them the person still writes one.
    knowApi
      .getPageVersions(page.id)
      .then((res) => setVersionLabels(res.data.map((v) => v.label)))
      .catch(() => {})
  }

  const saveVersion = async (label: string | null) => {
    if (!label) return
    await knowApi.createPageVersion(page.id, label)
    setSavingVersion(false)
    toast.success(t("versionSaved", { version: label }))
    onChanged()
  }

  const exportMarkdown = async () => {
    try {
      const { data } = await knowApi.exportPage(page.id)
      download(data.filename, data.markdown)
      if (data.lost.length > 0) {
        toast.info(t("exportedReduced"), {
          description: t("exportLost", { items: data.lost.join(", ") }),
        })
      }
    } catch {
      toast.error(t("exportFailed"))
    }
  }

  const deletePage = async () => {
    try {
      await knowApi.deletePage(page.id)
      toast.success(t("deleted"))
      router.push(`/know/spaces/${page.spaceId}`)
    } catch (err) {
      toast.error(
        err instanceof ApiError ? getErrorMessage(err) : t("deleteFailed")
      )
    }
  }

  const handleStatusRequest = (next: PageStatus) => {
    if (
      page.status === "DRAFT" &&
      next === "PUBLISHED" &&
      openCommentsCount > 0
    ) {
      setPublishConfirmOpen(true)
      return
    }
    onStatusChange(next)
  }

  return (
    <div className="flex shrink-0 items-center gap-3">
      <div className="flex items-center gap-1">
        {collab && <PresenceAvatars peers={collab.peers} />}
        <SyncStatus savingState={savingState} collabStatus={collab?.status} />
      </div>
      {isRestricted && (
        <Tooltip>
          <TooltipTrigger asChild>
            {canManage ? (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={restrictionLabel}
                onClick={() => setPageAccessOpen(true)}
              >
                <LockIcon className="size-4 text-muted-foreground" />
              </Button>
            ) : (
              <span
                className="inline-flex size-8 items-center justify-center text-muted-foreground"
                aria-label={restrictionLabel}
              >
                <LockIcon className="size-4" />
              </span>
            )}
          </TooltipTrigger>
          <TooltipContent>{restrictionLabel}</TooltipContent>
        </Tooltip>
      )}
      {showCommentsButton && onToggleComments && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant={commentsOpen ? "secondary" : "ghost"}
              size={openCommentsCount > 0 ? "sm" : "icon-sm"}
              aria-pressed={commentsOpen}
              aria-label={
                openCommentsCount > 0
                  ? tComments("openButtonCount", { count: openCommentsCount })
                  : tComments("openButton")
              }
              onClick={onToggleComments}
              className={openCommentsCount > 0 ? "gap-1.5 px-2" : undefined}
            >
              <MessageSquareIcon className="size-4" />
              {openCommentsCount > 0 && (
                <span className="text-xs font-medium tabular-nums">
                  {openCommentsCount > 99 ? "99+" : openCommentsCount}
                </span>
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {openCommentsCount > 0
              ? tComments("openButtonCount", { count: openCommentsCount })
              : tComments("openButton")}
          </TooltipContent>
        </Tooltip>
      )}
      <PageDetailsPopover
        page={page}
        pageTree={pageTree}
        availableTags={availableTags}
        canEdit={canEdit}
        canManage={canManage}
        onOpenPageAccess={() => setPageAccessOpen(true)}
        onParentChange={onParentChange}
        onTagsChange={onTagsChange}
        onCommentsEnabledChange={onCommentsEnabledChange}
      />
      <div className="flex items-center gap-1">
        <PageStatusControl
          page={page}
          canEdit={canEdit}
          onStatusChange={handleStatusRequest}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={t("actions")}>
              <MoreHorizontalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="w-max max-w-[calc(100vw-2rem)] min-w-52"
          >
            {canEdit && (
              <DropdownMenuItem onSelect={toggleEdit}>
                {editing ? <EyeIcon /> : <PencilIcon />}
                <span className="line-clamp-2">
                  {editing ? t("readingMode") : t("editingMode")}
                </span>
              </DropdownMenuItem>
            )}
            {space && canManage && (
              <DropdownMenuItem onSelect={() => setPageAccessOpen(true)}>
                <LockIcon />
                <span className="line-clamp-2">{t("pageAccess")}</span>
              </DropdownMenuItem>
            )}
            {space && canManage && (
              <DropdownMenuItem onSelect={() => setShareOpen(true)}>
                <Share2Icon />
                <span className="line-clamp-2">{t("spaceAccess")}</span>
              </DropdownMenuItem>
            )}
            {(canEdit || (space && canManage)) && <DropdownMenuSeparator />}
            {canEdit && !isWhiteboard && (
              <DropdownMenuItem onSelect={openSaveVersion}>
                <SaveIcon />
                <span className="line-clamp-2">{t("saveVersion")}</span>
              </DropdownMenuItem>
            )}
            {canEdit && !isWhiteboard && (
              <DropdownMenuItem onSelect={() => setVersionsOpen(true)}>
                <HistoryIcon />
                <span className="line-clamp-2">{t("history")}</span>
              </DropdownMenuItem>
            )}
            {isWhiteboard ? (
              onExportWhiteboard && (
                <>
                  <DropdownMenuItem onSelect={() => onExportWhiteboard("png")}>
                    <ImageIcon />
                    <span className="line-clamp-2">{tBoard("exportPng")}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => onExportWhiteboard("svg")}>
                    <FileImageIcon />
                    <span className="line-clamp-2">{tBoard("exportSvg")}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => onExportWhiteboard("excalidraw")}
                  >
                    <FileJsonIcon />
                    <span className="line-clamp-2">
                      {tBoard("exportExcalidraw")}
                    </span>
                  </DropdownMenuItem>
                </>
              )
            ) : (
              <DropdownMenuItem onSelect={() => void exportMarkdown()}>
                <DownloadIcon />
                <span className="line-clamp-2">{t("export")}</span>
              </DropdownMenuItem>
            )}
            {canEdit && <DropdownMenuSeparator />}
            {canEdit && page.status !== "ARCHIVED" && (
              <DropdownMenuItem onSelect={() => onStatusChange("ARCHIVED")}>
                <ArchiveIcon />
                <span className="line-clamp-2">{ts("archive")}</span>
              </DropdownMenuItem>
            )}
            {canEdit && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => setDeleteOpen(true)}
                >
                  <Trash2Icon />
                  <span className="line-clamp-2">{t("delete")}</span>
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {space && canManage && (
        <SharePageDialog
          pageId={page.id}
          pageName={page.title}
          open={pageAccessOpen}
          onOpenChange={setPageAccessOpen}
          onChanged={onChanged}
        />
      )}
      {space && canManage && (
        <ShareSpaceDialog
          spaceId={space.id}
          spaceName={space.name}
          open={shareOpen}
          onOpenChange={setShareOpen}
          onChanged={() => void refresh()}
        />
      )}
      {canEdit && (
        <PageVersionsSheet
          pageId={page.id}
          canEdit={canEdit}
          open={versionsOpen}
          onOpenChange={setVersionsOpen}
          onRestored={onChanged}
        />
      )}
      {savingVersion && (
        <VersionLabelDialog
          title={t("saveVersion")}
          description={t("saveVersionBody")}
          labels={versionLabels}
          onClose={() => setSavingVersion(false)}
          onSubmit={saveVersion}
        />
      )}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deleteBody")}
              {fileCount > 0 && ` ${t("deleteFiles", { count: fileCount })}`}
              {totalCommentsCount > 0 &&
                ` ${t("deleteComments", { count: totalCommentsCount })}`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={deletePage}>
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={publishConfirmOpen}
        onOpenChange={setPublishConfirmOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("publishWithCommentsTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("publishWithCommentsBody", { count: openCommentsCount })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setPublishConfirmOpen(false)
                onStatusChange("PUBLISHED")
              }}
            >
              {t("publishWithCommentsConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
