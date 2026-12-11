"use client"

import { useMemo, useState } from "react"
import { CheckIcon, LibraryIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Badge } from "@/components/ui/badge"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { EntityGlyph } from "@/components/shared/entity-glyph"
import type { DocumentListItem } from "@/lib/documents/types"
import type { PageTreeNode } from "@/lib/know-api"
import { buildTree, type TreeNode } from "@/lib/page-tree"
import { pageTitle } from "@/lib/page-title"
import { cn } from "@/lib/utils"

const ROOT = "__root__"

/** Pages in tree order with their depth, for an indented list. */
function flatten(
  nodes: TreeNode[],
  depth = 0
): { page: TreeNode; depth: number }[] {
  return nodes.flatMap((page) => [
    { page, depth },
    ...flatten(page.children, depth + 1),
  ])
}

/**
 * "Move to…" for a file: the space root (for managers) or any page of the space. Choosing a draft
 * says that readers will stop seeing the file.
 */
export function MoveFileDialog({
  doc,
  pages,
  canUseRoot,
  onMove,
  onClose,
}: {
  doc: DocumentListItem
  pages: PageTreeNode[]
  /** Managers of the space may put files at its root. */
  canUseRoot: boolean
  onMove: (pageId: string | null) => void
  onClose: () => void
}) {
  const t = useTranslations("know.content")
  const tc = useTranslations("common")
  const ts = useTranslations("know.status")
  const current = doc.pageId ?? ROOT
  const [picked, setPicked] = useState<string>(current)
  const rows = useMemo(() => flatten(buildTree(pages)), [pages])
  const pickedPage = pages.find((p) => p.id === picked)

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex flex-col overflow-hidden sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("moveTitle", { name: doc.name })}</DialogTitle>
          <DialogDescription>{t("moveDescription")}</DialogDescription>
        </DialogHeader>
        <Command className="min-h-0 flex-1 rounded-lg border">
          <CommandInput placeholder={t("moveSearch")} />
          <CommandList className="max-h-72">
            <CommandEmpty>{t("moveNoMatch")}</CommandEmpty>
            {canUseRoot && (
              <CommandItem
                value={ROOT}
                keywords={[t("spaceRoot")]}
                onSelect={() => setPicked(ROOT)}
              >
                <LibraryIcon />
                <span className="flex-1">{t("spaceRoot")}</span>
                {picked === ROOT && <CheckIcon />}
              </CommandItem>
            )}
            {rows.map(({ page, depth }) => (
              <CommandItem
                key={page.id}
                value={page.id}
                keywords={[pageTitle(page.title)]}
                onSelect={() => setPicked(page.id)}
                style={{ paddingLeft: 8 + depth * 16 }}
              >
                <EntityGlyph
                  iconType={page.iconType}
                  icon={page.icon}
                  emoji={page.emoji}
                />
                <span
                  className={cn(
                    "flex-1 truncate",
                    !page.title.trim() && "italic"
                  )}
                >
                  {pageTitle(page.title)}
                </span>
                {page.status !== "PUBLISHED" && (
                  <Badge variant="outline">{ts(page.status)}</Badge>
                )}
                {picked === page.id && <CheckIcon />}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
        {pickedPage && pickedPage.status !== "PUBLISHED" && (
          <Alert variant="warning">
            <AlertDescription>{t("moveToDraft")}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button
            disabled={picked === current}
            onClick={() => {
              onMove(picked === ROOT ? null : picked)
              onClose()
            }}
          >
            {t("moveConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
