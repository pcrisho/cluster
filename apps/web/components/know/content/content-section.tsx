"use client"

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from "react"
import { usePathname, useSearchParams } from "next/navigation"
import Link from "next/link"
import {
  FilePlusIcon,
  FolderOpenIcon,
  ListOrderedIcon,
  UploadIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { EntityGlyph } from "@/components/shared/entity-glyph"
import { SortHead } from "@/components/shared/sort-head"
import type { DocumentOwner } from "@/lib/documents/api"
import { acceptAttribute } from "@/lib/documents/file-types"
import { useFileGroups } from "@/lib/documents/use-file-groups"
import type { DocumentListItem } from "@/lib/documents/types"
import {
  DocumentIcon,
  formatFileSize,
  getMimeLabel,
} from "@/lib/documents/utils"
import type { PageTreeNode } from "@/lib/know-api"
import { useDates } from "@/lib/i18n/use-dates"
import { pageTitle } from "@/lib/page-title"
import { cn } from "@/lib/utils"

import { contentRows, type ContentRow, type ContentSort } from "./content-rows"
import { FileActions } from "./file-actions"
import { useFileDialogs } from "./use-file-dialogs"
import { DragRow } from "./drag-row"
import {
  ContentsGapGhost,
  ContentsGapProvider,
  useContentsGap,
} from "./use-contents-gap"
import { buildTree } from "@/lib/page-tree"
import { canEditSpace } from "@/lib/know-roles"
import type { DragItem } from "@/lib/space-drop"
import { useDroppable } from "@dnd-kit/core"
import { useSpace } from "@/components/know/space/space-context"
import { useSpaceDnd } from "@/components/know/space/space-dnd"
import { UploadProgress } from "./upload-progress"
import { useFileUploads } from "./use-file-uploads"

interface ContentSectionProps {
  spaceId: string
  /** The page or the space root whose contents these are. */
  owner: DocumentOwner
  childPages: PageTreeNode[]
  files: DocumentListItem[]
  /** May upload, delete and (later) move files here: page EDIT, space MANAGE. */
  canWriteFiles: boolean
  /** Shown in the empty state for those who can create a page here. */
  onCreatePage?: () => void
  /** A file was added, changed or removed: fetch the space's files again. */
  onFilesChanged: () => void
}

const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files")

/**
 * "Contents" of a page or of the space root: its child pages and its files in one list, like a
 * folder. Files can be dropped on it or picked, several at once.
 */
export function ContentSection({
  spaceId,
  owner,
  childPages,
  files,
  canWriteFiles,
  onCreatePage,
  onFilesChanged,
}: ContentSectionProps) {
  const t = useTranslations("know.content")
  const ts = useTranslations("know.status")
  const dates = useDates()
  const input = useRef<HTMLInputElement>(null)
  const [sort, setSort] = useState<ContentSort>("manual")
  const [order, setOrder] = useState<"asc" | "desc">("asc")
  const [dragging, setDragging] = useState(false)
  const fileDialogs = useFileDialogs()
  const { canEdit, canManage, pages } = useSpace()
  const { over, active, registerGap } = useSpaceDnd()
  const manual = sort === "manual"
  const ownerPageId = owner.kind === "page" ? owner.id : null
  // In manual order the rows make room where the drop lands; sorted by name or date, the whole
  // section takes a drop into what is shown (and its page rows into themselves).
  const ownerDropId = manual ? "contents" : `owner:${owner.id}`
  const { setNodeRef: setDropRef } = useDroppable({
    id: ownerDropId,
    data: {
      target: manual
        ? { kind: "contents" }
        : { kind: "into", pageId: ownerPageId },
    },
  })
  const canDrag = (row: ContentRow) =>
    row.kind === "page"
      ? row.page.myRole
        ? canEditSpace(row.page.myRole)
        : canEdit
      : fileDialogs.canWrite(row.doc)
  const openFile = fileDialogs.open
  const uploads = useFileUploads(owner, onFilesChanged)
  const fileGroups = useFileGroups()

  // `?file=<id>` (from search) opens that file's viewer once; the parameter is dropped so a reload does not.
  const fileParam = useSearchParams().get("file")
  const pathname = usePathname()
  useEffect(() => {
    const doc = fileParam && files.find((f) => f.id === fileParam)
    if (!doc) return
    queueMicrotask(() => openFile(doc))
    window.history.replaceState(null, "", pathname)
  }, [fileParam, files, pathname, openFile])

  const rows = contentRows(childPages, files, sort, order, pageTitle)
  const rowsBox = useRef<HTMLDivElement | null>(null)
  const roots = useMemo(() => buildTree(pages), [pages])
  const gapRows = useMemo(
    () =>
      rows.map((r) => ({
        key: `${r.kind}:${r.id}`,
        kind: r.kind,
        id: r.id,
        name: r.name,
      })),
    [rows]
  )
  const contentsGap = useContentsGap({
    container: rowsBox,
    rows: gapRows,
    ownerPageId,
    pages,
    roots,
    can: { edit: canEdit, manage: canManage },
  })
  useEffect(() => {
    if (!manual) return
    registerGap("contents", contentsGap.resolver)
    return () => registerGap("contents", null)
  }, [manual, registerGap, contentsGap.resolver])
  const onSort = (next: ContentSort) => {
    setOrder(
      next === sort && order === "asc"
        ? "desc"
        : next === sort
          ? "asc"
          : next === "updated"
            ? "desc"
            : "asc"
    )
    setSort(next)
  }

  const dropProps = canWriteFiles
    ? {
        onDragOver: (e: DragEvent) => {
          if (!hasFiles(e)) return
          e.preventDefault()
          setDragging(true)
        },
        onDragLeave: (e: DragEvent) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null))
            setDragging(false)
        },
        onDrop: (e: DragEvent) => {
          if (!hasFiles(e)) return
          e.preventDefault()
          setDragging(false)
          uploads.start(Array.from(e.dataTransfer.files))
        },
      }
    : {}

  if (
    rows.length === 0 &&
    uploads.entries.length === 0 &&
    !canWriteFiles &&
    !onCreatePage
  )
    return null

  const updated = (row: ContentRow) => {
    const by =
      row.kind === "page"
        ? (row.page.lastEditedBy ?? row.page.author)
        : row.doc.updatedBy
    return by
      ? t("updatedBy", {
          when: dates.relative(row.updatedAt),
          name: `${by.firstName} ${by.lastName}`,
        })
      : dates.relative(row.updatedAt)
  }
  const icon = (row: ContentRow) =>
    row.kind === "page" ? (
      <EntityGlyph
        iconType={row.page.iconType}
        icon={row.page.icon}
        emoji={row.page.emoji}
        className="size-4 shrink-0 text-muted-foreground"
      />
    ) : (
      <DocumentIcon
        mimetype={row.doc.currentVersion.mimetype}
        name={row.doc.name}
        className="size-4 shrink-0 text-muted-foreground"
      />
    )
  const name = (row: ContentRow) =>
    row.kind === "page" ? (
      <Link
        href={`/know/spaces/${spaceId}/${row.id}`}
        draggable={false}
        className="truncate font-medium hover:underline focus-visible:underline focus-visible:outline-none"
      >
        {row.name}
      </Link>
    ) : (
      <button
        type="button"
        onClick={() => fileDialogs.open(row.doc)}
        className="truncate text-left font-medium hover:underline focus-visible:underline focus-visible:outline-none"
      >
        {row.name}
      </button>
    )
  const status = (row: ContentRow) =>
    row.kind === "page" && row.page.status !== "PUBLISHED" ? (
      <Badge variant="outline">{ts(row.page.status)}</Badge>
    ) : null
  const actions = (row: ContentRow) =>
    row.kind === "file" ? (
      <FileActions
        doc={row.doc}
        canWrite={fileDialogs.canWrite(row.doc)}
        handlers={fileDialogs.handlers}
      />
    ) : null

  return (
    <section
      ref={(el) => setDropRef(el)}
      aria-labelledby={`contents-${owner.id}`}
      className={cn(
        "@container relative flex flex-col gap-3 rounded-xl",
        "transition-shadow duration-100 motion-reduce:transition-none",
        (dragging ||
          ((!manual || rows.length === 0) &&
            over?.id === ownerDropId &&
            !over.refused)) &&
          "ring-2 ring-primary ring-offset-4 ring-offset-background",
        over?.id === ownerDropId &&
          over.refused &&
          !manual &&
          "ring-1 ring-danger-border ring-offset-4 ring-offset-background"
      )}
      {...dropProps}
    >
      <header className="flex items-center justify-between gap-2">
        <h2
          id={`contents-${owner.id}`}
          className="text-sm font-medium text-muted-foreground"
        >
          {t("title")}
        </h2>
        <div className="flex items-center gap-1">
          {!manual && rows.length > 1 && (
            <Button size="sm" variant="ghost" onClick={() => setSort("manual")}>
              <ListOrderedIcon data-icon="inline-start" />
              {t("manualOrder")}
            </Button>
          )}
          {canWriteFiles && rows.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => input.current?.click()}
            >
              <UploadIcon data-icon="inline-start" />
              {t("upload")}
            </Button>
          )}
        </div>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept={acceptAttribute("attachment", fileGroups)}
          onChange={(e) => {
            uploads.start(Array.from(e.target.files ?? []))
            e.target.value = ""
          }}
        />
      </header>

      <UploadProgress
        entries={uploads.entries}
        onRetry={uploads.retry}
        onClear={uploads.clear}
      />

      {rows.length === 0 ? (
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FolderOpenIcon />
            </EmptyMedia>
            <EmptyTitle>{t("emptyTitle")}</EmptyTitle>
            <EmptyDescription>
              {canWriteFiles ? t("emptyWriter") : t("emptyReader")}
            </EmptyDescription>
          </EmptyHeader>
          {(onCreatePage || canWriteFiles) && (
            <EmptyContent className="flex-row flex-wrap justify-center">
              {onCreatePage && (
                <Button size="sm" variant="outline" onClick={onCreatePage}>
                  <FilePlusIcon data-icon="inline-start" />
                  {t("newPage")}
                </Button>
              )}
              {canWriteFiles && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => input.current?.click()}
                >
                  <UploadIcon data-icon="inline-start" />
                  {t("upload")}
                </Button>
              )}
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <ContentsGapProvider value={contentsGap.store}>
          <div ref={rowsBox} className="relative">
            <ContentsGapGhost
              label={active ? ghostLabel(active, pages) : null}
            />
            <Table className="hidden @xl:table">
              <TableHeader>
                <TableRow>
                  <SortHead
                    label={t("name")}
                    sort="name"
                    active={sort === "name"}
                    order={order}
                    onSort={onSort}
                  />
                  <TableHead>{t("type")}</TableHead>
                  <SortHead
                    label={t("updated")}
                    sort="updated"
                    active={sort === "updated"}
                    order={order}
                    onSort={onSort}
                  />
                  <TableHead className="text-right">{t("size")}</TableHead>
                  <TableHead className="w-8">
                    <span className="sr-only">{t("actions")}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <DragRow
                    key={`${row.kind}:${row.id}`}
                    row={row}
                    variant="table"
                    canDrag={canDrag(row)}
                    manual={manual}
                  >
                    <TableCell className="w-1/2 max-w-0">
                      <div className="flex min-w-0 items-center gap-2">
                        {icon(row)}
                        {name(row)}
                        {status(row)}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {row.kind === "page"
                        ? t("page")
                        : getMimeLabel(
                            row.doc.currentVersion.mimetype,
                            row.doc.name
                          )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {updated(row)}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground tabular-nums">
                      {row.kind === "file"
                        ? formatFileSize(row.doc.currentVersion.size)
                        : "—"}
                    </TableCell>
                    <TableCell>{actions(row)}</TableCell>
                  </DragRow>
                ))}
              </TableBody>
            </Table>

            <ul className="flex flex-col divide-y rounded-xl border @xl:hidden">
              {rows.map((row) => (
                <DragRow
                  key={`${row.kind}:${row.id}`}
                  row={row}
                  variant="list"
                  canDrag={canDrag(row)}
                  manual={manual}
                  className="flex items-center gap-3 px-3 py-2.5"
                >
                  {icon(row)}
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div className="flex min-w-0 items-center gap-2 text-sm">
                      {name(row)}
                      {status(row)}
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {row.kind === "page"
                        ? t("page")
                        : `${getMimeLabel(row.doc.currentVersion.mimetype, row.doc.name)} · ${formatFileSize(row.doc.currentVersion.size)}`}
                      {" · "}
                      {updated(row)}
                    </p>
                  </div>
                  {actions(row)}
                </DragRow>
              ))}
            </ul>
          </div>
        </ContentsGapProvider>
      )}

      {canWriteFiles && rows.length > 0 && (
        <p className="hidden text-xs text-muted-foreground @xl:block">
          {t("dropHint")}
        </p>
      )}

      {fileDialogs.dialogs}
    </section>
  )
}

/** What the gap shows: the dragged page or file, as its row reads. */
function ghostLabel(item: DragItem, pages: PageTreeNode[]): ReactNode {
  if (item.kind === "file")
    return (
      <>
        <DocumentIcon
          mimetype={item.doc.currentVersion.mimetype}
          name={item.doc.name}
          className="size-4 shrink-0"
        />
        <span className="truncate">{item.doc.name}</span>
      </>
    )
  const page = pages.find((p) => p.id === item.id)
  return (
    <>
      <EntityGlyph
        iconType={page?.iconType ?? "LUCIDE"}
        icon={page?.icon ?? null}
        emoji={page?.emoji ?? null}
        className="size-4 shrink-0"
      />
      <span className="truncate">{pageTitle(page?.title ?? "")}</span>
    </>
  )
}
