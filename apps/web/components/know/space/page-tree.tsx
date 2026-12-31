"use client"

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import Link from "next/link"
import { useDraggable, useDroppable } from "@dnd-kit/core"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronRightIcon,
  IndentDecreaseIcon,
  IndentIncreaseIcon,
  LockIcon,
  MoreHorizontalIcon,
  PlusIcon,
  ShapesIcon,
} from "lucide-react"

import type { DocumentListItem } from "@/lib/documents/types"
import type { FileActionHandlers } from "@/components/know/content/file-actions"
import type { PageKind, PageTreeNode } from "@/lib/know-api"
import { canEditSpace } from "@/lib/know-roles"
import { pageTitle } from "@/lib/page-title"
import {
  buildTree,
  planMove,
  type MoveAction,
  type TreeNode,
} from "@/lib/page-tree"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { EntityGlyph } from "@/components/shared/entity-glyph"
import { TreeFileRow } from "@/components/know/space/page-tree-file-row"
import { useSpaceDnd } from "@/components/know/space/space-dnd"
import {
  TREE_INDENT,
  TreeGapProvider,
  useGapState,
  useRowGap,
  useTreeGap,
} from "@/components/know/space/use-tree-gap"
import { useFlash } from "@/hooks/use-flash"
import { useHoverExpand } from "@/hooks/use-hover-expand"
import { DocumentIcon } from "@/lib/documents/utils"
import { compareNames, flattenTree } from "@/lib/tree-gap"
import { useTranslations } from "next-intl"

interface PageTreeProps {
  spaceId: string
  pages: PageTreeNode[]
  activeId?: string
  canEdit: boolean
  /** Files of the space, shown under their page (the space's own at the end of the root). */
  files: DocumentListItem[]
  /** May put files at the space root. */
  canManage: boolean
  /** The `⋯` actions of files, and whether one may be changed (moved, deleted). */
  fileActions: {
    handlers: FileActionHandlers
    canWrite: (doc: DocumentListItem) => boolean
  }
  onMove: (id: string, action: MoveAction) => void
  onCreateChild: (parentId: string, kind?: PageKind) => void
  /** Called after following a link, so a drawer can close. */
  onNavigate?: () => void
}

/** Each move's label is `know.tree.<action>`. */
const MOVES: { action: MoveAction; icon: typeof ArrowUpIcon }[] = [
  { action: "up", icon: ArrowUpIcon },
  { action: "down", icon: ArrowDownIcon },
  { action: "indent", icon: IndentIncreaseIcon },
  { action: "outdent", icon: IndentDecreaseIcon },
]

/**
 * The page tree with each page's files. Dragging is the space's `SpaceDnd`; over the tree, the rows
 * make room where the dragged page or file would land (`useTreeGap`).
 */
export function PageTree({ pages, files, canManage, ...rest }: PageTreeProps) {
  const roots = useMemo(() => buildTree(pages), [pages])
  // Files by the page that owns them; "" holds the space's own.
  const filesByOwner = useMemo(() => {
    const map = new Map<string, DocumentListItem[]>()
    for (const f of [...files].sort((a, b) => compareNames(a.name, b.name))) {
      const key = f.pageId ?? ""
      map.set(key, [...(map.get(key) ?? []), f])
    }
    return map
  }, [files])
  // Every branch is open unless the person closed it.
  const key = `know:tree:collapsed:${rest.spaceId}`
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    if (typeof window === "undefined") return new Set()
    try {
      const raw = JSON.parse(window.localStorage.getItem(key) ?? "[]")
      return new Set(Array.isArray(raw) ? raw.map(String) : [])
    } catch {
      return new Set()
    }
  })
  const toggle = (id: string) => {
    const next = new Set(collapsed)
    if (!next.delete(id)) next.add(id)
    setCollapsed(next)
    try {
      window.localStorage.setItem(key, JSON.stringify([...next]))
    } catch {
      // Storage unavailable: the branch still toggles for this visit.
    }
  }
  const rows = useMemo(
    () => flattenTree(roots, (id) => !collapsed.has(id), filesByOwner),
    [roots, collapsed, filesByOwner]
  )
  const names = useMemo(
    () => new Map(files.map((f) => [f.id, f.name])),
    [files]
  )
  const container = useRef<HTMLDivElement | null>(null)
  const { store, resolver } = useTreeGap({
    container,
    rows,
    roots,
    pages,
    collapsed,
    names,
    can: { edit: rest.canEdit, manage: canManage },
  })
  const { registerGap } = useSpaceDnd()
  useEffect(() => {
    registerGap("tree", resolver)
    return () => registerGap("tree", null)
  }, [registerGap, resolver])
  // The whole panel takes drops: below the rows is the space root.
  const { setNodeRef } = useDroppable({
    id: "tree",
    data: { target: { kind: "tree" } },
  })

  return (
    <TreeGapProvider value={store}>
      <ResumeBranch collapsed={collapsed} onOpen={toggle} />
      <div
        ref={(el) => {
          container.current = el
          setNodeRef(el)
        }}
        className="relative min-h-full pb-6"
      >
        <TreeGap pages={pages} />
        <ul className="flex flex-col gap-0.5" role="tree">
          {roots.map((node) => (
            <Row
              key={node.id}
              node={node}
              depth={0}
              roots={roots}
              collapsed={collapsed}
              onToggle={toggle}
              filesByOwner={filesByOwner}
              {...rest}
            />
          ))}
          {(filesByOwner.get("") ?? []).map((doc) => (
            <TreeFileRow
              key={doc.id}
              doc={doc}
              depth={0}
              canMove={rest.fileActions.canWrite(doc)}
              handlers={rest.fileActions.handlers}
            />
          ))}
        </ul>
      </div>
    </TreeGapProvider>
  )
}

/** A closed branch opens after the pointer rests on it while dragging. */
function ResumeBranch({
  collapsed,
  onOpen,
}: {
  collapsed: Set<string>
  onOpen: (id: string) => void
}) {
  const resting = useGapState((s) => s.restingOn)
  useHoverExpand(resting && collapsed.has(resting) ? resting : null, onOpen)
  return null
}

/** The room the rows make: a dashed copy of what is dragged, at its level, sliding as it moves. */
function TreeGap({ pages }: { pages: PageTreeNode[] }) {
  const gap = useGapState((s) => s.gap)
  const { active } = useSpaceDnd()
  if (!gap || !active) return null
  const page =
    active.kind === "page" ? pages.find((p) => p.id === active.id) : undefined
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute top-0 right-0 z-10 flex items-center gap-2 rounded-md bg-primary/5 pl-6 text-sm text-muted-foreground outline-1 -outline-offset-1 outline-primary/60 transition-transform duration-150 ease-out outline-dashed motion-reduce:transition-none"
      style={{
        height: gap.height,
        left: gap.depth * TREE_INDENT,
        transform: `translateY(${gap.top}px)`,
      }}
    >
      {active.kind === "file" ? (
        <>
          <DocumentIcon
            mimetype={active.doc.currentVersion.mimetype}
            name={active.doc.name}
            className="size-4 shrink-0"
          />
          <span className="truncate pr-2">{active.doc.name}</span>
        </>
      ) : (
        <>
          <EntityGlyph
            iconType={page?.iconType ?? "LUCIDE"}
            icon={page?.icon ?? null}
            emoji={page?.emoji ?? null}
            className="shrink-0"
          />
          <span className="truncate pr-2">{pageTitle(page?.title ?? "")}</span>
        </>
      )}
    </div>
  )
}

interface RowProps extends Omit<
  PageTreeProps,
  "pages" | "files" | "canManage"
> {
  filesByOwner: Map<string, DocumentListItem[]>
  node: TreeNode
  depth: number
  roots: TreeNode[]
  collapsed: Set<string>
  onToggle: (id: string) => void
}

function Row({
  node,
  depth,
  roots,
  collapsed,
  onToggle,
  filesByOwner,
  ...rest
}: RowProps) {
  const ts = useTranslations("know.status")
  const t = useTranslations("know.tree")
  const tBoard = useTranslations("know.whiteboard")
  const {
    spaceId,
    activeId,
    canEdit,
    onMove,
    onCreateChild,
    onNavigate,
    fileActions,
  } = rest
  const nodeCanEdit = node.myRole ? canEditSpace(node.myRole) : canEdit
  const drag = useDraggable({
    id: `tree-page:${node.id}`,
    data: { item: { kind: "page", id: node.id } },
    disabled: !nodeCanEdit,
  })
  const { landedId } = useSpaceDnd()
  const flash = useFlash<HTMLDivElement>(landedId === node.id)
  const gap = useRowGap(`page:${node.id}`)
  // While dragging: the page the item lands in, with its guide line, so the level reads at a glance.
  const isTarget = useGapState((s) => s.parentId === node.id)
  const ownFiles = filesByOwner.get(node.id) ?? []
  const hasChildren = node.children.length > 0 || ownFiles.length > 0
  const isOpen = !collapsed.has(node.id)
  const active = node.id === activeId

  return (
    <li
      role="treeitem"
      aria-expanded={hasChildren ? isOpen : undefined}
      aria-selected={active}
    >
      <div
        ref={(el) => {
          drag.setNodeRef(el)
          flash(el)
        }}
        data-tree-key={`page:${node.id}`}
        {...drag.attributes}
        {...drag.listeners}
        className={cn(
          "group/row relative flex items-center rounded-md pr-1 text-sm",
          active
            ? "bg-accent font-medium text-accent-foreground"
            : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
          drag.isDragging &&
            !gap.dragging &&
            "bg-muted/30 outline-1 -outline-offset-1 outline-border outline-dashed *:opacity-40",
          gap.hidden && "opacity-0",
          isTarget && "bg-primary/10 text-foreground",
          gap.dragging &&
            "transition-transform duration-150 ease-out motion-reduce:transition-none"
        )}
        style={{
          marginLeft: depth * TREE_INDENT,
          transform: gap.offset ? `translateY(${gap.offset}px)` : undefined,
        }}
      >
        <Button
          variant="ghost"
          size="icon-xs"
          className={cn("shrink-0", !hasChildren && "invisible")}
          aria-label={isOpen ? t("collapse") : t("expand")}
          tabIndex={hasChildren ? 0 : -1}
          onClick={() => onToggle(node.id)}
        >
          <ChevronRightIcon
            className={cn("transition-transform", isOpen && "rotate-90")}
          />
        </Button>
        <Link
          href={`/know/spaces/${spaceId}/${node.id}`}
          aria-current={active ? "page" : undefined}
          onClick={onNavigate}
          draggable={false}
          className="flex min-w-0 flex-1 items-center gap-2 py-1.5 outline-none focus-visible:underline pointer-coarse:pr-7"
        >
          <EntityGlyph
            iconType={node.iconType}
            icon={node.icon}
            emoji={node.emoji}
            className="shrink-0"
          />
          <span className={cn("truncate pr-1", !node.title.trim() && "italic")}>
            {pageTitle(node.title)}
          </span>
          {(node.restricted || node.inheritedRestricted) && (
            <span
              className={cn(
                "shrink-0",
                node.restricted
                  ? "text-muted-foreground"
                  : "text-muted-foreground/60"
              )}
              title={
                node.restricted ? t("restricted") : t("inheritedRestricted")
              }
            >
              <LockIcon aria-hidden className="size-3" />
              <span className="sr-only">
                {node.restricted ? t("restricted") : t("inheritedRestricted")}
              </span>
            </span>
          )}
          {node.status !== "PUBLISHED" && (
            <span
              className="ml-auto shrink-0 group-focus-within/row:hidden group-hover/row:hidden"
              title={ts(node.status)}
            >
              <Badge
                variant="outline"
                className="hidden @min-[240px]:inline-flex"
              >
                {ts(node.status)}
              </Badge>
              <span
                aria-hidden
                className="block size-1.5 rounded-full bg-muted-foreground @min-[240px]:hidden"
              />
              <span className="sr-only @min-[240px]:hidden">
                {ts(node.status)}
              </span>
            </span>
          )}
        </Link>
        {nodeCanEdit && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t("actions", { title: pageTitle(node.title) })}
                className="absolute right-1 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
              >
                <MoreHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              <DropdownMenuItem onSelect={() => onCreateChild(node.id)}>
                <PlusIcon />
                {t("newSubpage")}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => onCreateChild(node.id, "WHITEBOARD")}
              >
                <ShapesIcon />
                {tBoard("newWhiteboard")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {MOVES.map(({ action, icon: Icon }) => (
                <DropdownMenuItem
                  key={action}
                  disabled={planMove(roots, node.id, action) === null}
                  onSelect={() => onMove(node.id, action)}
                >
                  <Icon />
                  {t(action)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {hasChildren && isOpen && (
        <ul
          role="group"
          // A guide from under the chevron along the children: who belongs to whom.
          className={cn(
            "relative flex flex-col gap-0.5 before:pointer-events-none before:absolute before:inset-y-0 before:left-(--guide) before:w-px before:bg-border before:transition-colors motion-reduce:before:transition-none",
            isTarget && "before:bg-primary"
          )}
          style={
            { "--guide": `${depth * TREE_INDENT + 12}px` } as CSSProperties
          }
        >
          {node.children.map((child) => (
            <Row
              key={child.id}
              node={child}
              depth={depth + 1}
              roots={roots}
              collapsed={collapsed}
              onToggle={onToggle}
              filesByOwner={filesByOwner}
              {...rest}
            />
          ))}
          {ownFiles.map((doc) => (
            <TreeFileRow
              key={doc.id}
              doc={doc}
              depth={depth + 1}
              canMove={fileActions.canWrite(doc)}
              handlers={fileActions.handlers}
            />
          ))}
        </ul>
      )}
    </li>
  )
}
