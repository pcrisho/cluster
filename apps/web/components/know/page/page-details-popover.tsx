"use client"

import {
  CornerDownLeftIcon,
  InfoIcon,
  LockIcon,
  PlusIcon,
  TagsIcon,
} from "lucide-react"

import type { PageDetail, PageTreeNode, Tag } from "@/lib/know-api"
import { pageTitle } from "@/lib/page-title"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { PageParentPicker } from "@/components/know/page-parent-picker"
import { PageTagsEditor } from "@/components/know/page-tags-editor"
import { useDates } from "@/lib/i18n/use-dates"
import { useTranslations } from "next-intl"

interface PageDetailsPopoverProps {
  page: PageDetail
  pageTree: PageTreeNode[]
  availableTags: Tag[]
  canEdit: boolean
  canManage?: boolean
  onOpenPageAccess?: () => void
  onParentChange: (parentId: string | null) => void
  onTagsChange: (tagIds: string[]) => void
  onCommentsEnabledChange?: (enabled: boolean) => void
}

/** Everything about a page that is not its text: place in the tree, tags, authorship. */
export function PageDetailsPopover({
  page,
  pageTree,
  availableTags,
  canEdit,
  canManage,
  onOpenPageAccess,
  onParentChange,
  onTagsChange,
  onCommentsEnabledChange,
}: PageDetailsPopoverProps) {
  const dates = useDates()
  const t = useTranslations("know.details")
  const tagIds = page.tags?.map((t) => t.tag.id) ?? []
  const parent = pageTree.find((p) => p.id === page.parentId)
  const author = page.author
    ? `${page.author.firstName} ${page.author.lastName}`
    : t("unknown")
  const versions = page._count?.versions ?? 0
  const nearestAncestor = page.inheritedFrom?.[page.inheritedFrom.length - 1]
  const accessLabel = page.restricted
    ? t("accessRestricted")
    : nearestAncestor
      ? t("accessInheritedFrom", { name: pageTitle(nearestAncestor.title) })
      : t("accessInherited")
  const isRestricted = Boolean(page.restricted || page.inheritedRestricted)

  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={t("details")}>
              <InfoIcon />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>{t("details")}</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-80 gap-4">
        <dl className="grid grid-cols-[5.5rem_1fr] items-center gap-x-3 gap-y-3 text-sm">
          <dt className="text-muted-foreground">{t("parent")}</dt>
          <dd className="min-w-0">
            {canEdit ? (
              <PageParentPicker
                pages={pageTree}
                value={page.parentId}
                onChange={onParentChange}
                currentPageId={page.id}
              >
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full justify-start"
                >
                  <CornerDownLeftIcon data-icon="inline-start" />
                  <span className="truncate">
                    {parent ? pageTitle(parent.title) : t("topLevel")}
                  </span>
                </Button>
              </PageParentPicker>
            ) : (
              <span className="truncate">
                {parent ? pageTitle(parent.title) : t("topLevel")}
              </span>
            )}
          </dd>

          <dt className="text-muted-foreground">{t("tags")}</dt>
          <dd className="flex flex-wrap items-center gap-1">
            {tagIds.map((id) => {
              const tag = availableTags.find((t) => t.id === id)
              return tag ? (
                <Badge key={id} variant="secondary">
                  <TagsIcon data-icon="inline-start" />
                  {tag.name}
                </Badge>
              ) : null
            })}
            {canEdit && (
              <PageTagsEditor
                availableTags={availableTags}
                value={tagIds}
                onChange={onTagsChange}
              >
                <Button variant="outline" size="xs">
                  <PlusIcon data-icon="inline-start" />
                  {tagIds.length === 0 ? t("addTag") : t("edit")}
                </Button>
              </PageTagsEditor>
            )}
            {!canEdit && tagIds.length === 0 && (
              <span className="text-muted-foreground">{t("none")}</span>
            )}
          </dd>
        </dl>

        <dl className="grid grid-cols-[5.5rem_1fr] items-center gap-x-3 gap-y-2 border-t pt-4 text-sm">
          <dt className="text-muted-foreground">{t("access")}</dt>
          <dd className="min-w-0">
            {canManage && onOpenPageAccess ? (
              <Button
                variant="outline"
                size="xs"
                className="max-w-full justify-start"
                onClick={onOpenPageAccess}
              >
                {isRestricted && <LockIcon data-icon="inline-start" />}
                <span className="truncate">{accessLabel}</span>
              </Button>
            ) : (
              <span className="inline-flex max-w-full items-center gap-1.5">
                {isRestricted && (
                  <LockIcon className="size-3.5 shrink-0 text-muted-foreground" />
                )}
                <span className="truncate">{accessLabel}</span>
              </span>
            )}
          </dd>
          <dt className="text-muted-foreground">{t("author")}</dt>
          <dd>{author}</dd>
          <dt className="text-muted-foreground">{t("updated")}</dt>
          <dd>{dates.relative(page.updatedAt)}</dd>
          <dt className="text-muted-foreground">{t("versions")}</dt>
          <dd>{versions}</dd>
          {page.commentsPolicy?.featureEnabled && (
            <>
              <dt className="text-muted-foreground">{t("comments")}</dt>
              <dd className="flex items-center justify-between gap-2">
                {!page.commentsPolicy.spaceEnabled ? (
                  <span className="text-xs text-muted-foreground">
                    {t("commentsSpaceOff")}
                  </span>
                ) : canEdit && onCommentsEnabledChange ? (
                  <>
                    <span className="text-xs text-muted-foreground">
                      {page.commentsEnabled !== false
                        ? t("commentsOn")
                        : t("commentsOff")}
                    </span>
                    <Switch
                      aria-label={t("comments")}
                      checked={page.commentsEnabled !== false}
                      onCheckedChange={onCommentsEnabledChange}
                    />
                  </>
                ) : (
                  <span>
                    {page.commentsEnabled !== false
                      ? t("commentsOn")
                      : t("commentsOff")}
                  </span>
                )}
              </dd>
            </>
          )}
        </dl>
      </PopoverContent>
    </Popover>
  )
}
