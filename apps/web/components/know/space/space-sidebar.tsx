"use client"

import { useState } from "react"
import { useParams } from "next/navigation"
import {
  PanelLeftCloseIcon,
  PlusIcon,
  ShapesIcon,
  UploadIcon,
} from "lucide-react"

import { planMove, buildTree, type MoveAction } from "@/lib/page-tree"
import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { ImportMarkdownDialog } from "@/components/know/import-markdown-dialog"
import { PageTree } from "@/components/know/space/page-tree"
import { SpaceSwitcher } from "@/components/know/space/space-switcher"
import { useSpace } from "@/components/know/space/space-context"
import { useCreatePage } from "@/components/know/use-create-page"
import { useSpaceDnd } from "@/components/know/space/space-dnd"
import { useFileDialogs } from "@/components/know/content/use-file-dialogs"
import { useTranslations } from "next-intl"

/** Space switcher and the full page tree; the same content sits in a drawer on narrow screens. */
export function SpaceSidebar({
  onNavigate,
  onHide,
}: {
  onNavigate?: () => void
  /** Present when the sidebar sits in a collapsible panel. */
  onHide?: () => void
}) {
  const t = useTranslations("know.space")
  const tBoard = useTranslations("know.whiteboard")
  const { space, spaceId, pages, files, canEdit, canManage, refresh } =
    useSpace()
  const params = useParams<{ pageId?: string }>()
  const { create, isCreating } = useCreatePage(spaceId, refresh)
  const [importOpen, setImportOpen] = useState(false)
  const fileDialogs = useFileDialogs()
  const { movePage } = useSpaceDnd()

  if (!space) return null

  const move = (id: string, action: MoveAction) => {
    const target = planMove(buildTree(pages), id, action)
    if (target) void movePage(id, target)
  }

  return (
    <div className="@container flex h-full min-h-0 flex-col gap-2 p-3">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <SpaceSwitcher space={space} />
        </div>
        {onHide && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-8 shrink-0 [&_svg:not([class*='size-'])]:size-4"
                aria-label={t("hidePages")}
                onClick={onHide}
              >
                <PanelLeftCloseIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("hidePages")}</TooltipContent>
          </Tooltip>
        )}
      </div>
      <div className="flex items-center justify-between pl-2">
        <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {t("pages")}
        </h2>
        {canEdit && (
          <div className="flex gap-0.5">
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t("importMarkdown")}
              onClick={() => setImportOpen(true)}
            >
              <UploadIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t("newPage")}
              disabled={isCreating}
              onClick={() => void create()}
            >
              <PlusIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={tBoard("newWhiteboard")}
              disabled={isCreating}
              onClick={() => void create(undefined, "WHITEBOARD")}
            >
              <ShapesIcon />
            </Button>
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {pages.length === 0 && !files.some((f) => !f.pageId) ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">
            {t("noPagesShort")}
          </p>
        ) : (
          <PageTree
            spaceId={spaceId}
            pages={pages}
            activeId={params?.pageId}
            canEdit={canEdit}
            files={files}
            canManage={canManage}
            fileActions={fileDialogs}
            onMove={move}
            onCreateChild={(parentId, kind) => void create(parentId, kind)}
            onNavigate={onNavigate}
          />
        )}
      </div>
      {fileDialogs.dialogs}
      {canEdit && (
        <ImportMarkdownDialog
          spaceId={spaceId}
          open={importOpen}
          onOpenChange={setImportOpen}
          onImported={refresh}
        />
      )}
    </div>
  )
}
