"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { useDefaultLayout, usePanelRef } from "react-resizable-panels"
import Link from "next/link"
import { useParams } from "next/navigation"
import { FileStackIcon, PanelLeftIcon, PanelLeftOpenIcon } from "lucide-react"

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
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { useIsBelow } from "@/hooks/use-mobile"
import { SpaceProvider, useSpace } from "@/components/know/space/space-context"
import { SpaceSidebar } from "@/components/know/space/space-sidebar"
import { SpaceDnd } from "@/components/know/space/space-dnd"
import { FileViewerHost } from "@/components/shared/documents/file-viewer-host"
import { useTranslations } from "next-intl"

/** localStorage when available; reads and writes never throw. */
function safeStorage() {
  return {
    getItem: (k: string) => {
      try {
        return window.localStorage.getItem(k)
      } catch {
        return null
      }
    },
    setItem: (k: string, v: string) => {
      try {
        window.localStorage.setItem(k, v)
      } catch {
        // Not persisted; the layout still works for this visit.
      }
    },
  }
}

const WIDTH_KEY = "know-space-sidebar:width"

/** Last expanded sidebar width in px, so Show reopens at it; 288 when unknown. */
function readWidth() {
  try {
    const px = Number(window.localStorage.getItem(WIDTH_KEY))
    return px >= 200 && px <= 480 ? px : 288
  } catch {
    return 288
  }
}

function saveWidth(px: number) {
  try {
    window.localStorage.setItem(WIDTH_KEY, String(Math.round(px)))
  } catch {
    // Not remembered; Show falls back to 288 px.
  }
}

/** Frame shared by a space's home and its pages: a persistent page tree beside the content. */
export function SpaceShell({ children }: { children: ReactNode }) {
  const { spaceId } = useParams<{ spaceId: string }>()
  return (
    <SpaceProvider key={spaceId} spaceId={spaceId}>
      <SpaceDnd>
        <SpaceFileViewer>
          <Frame>{children}</Frame>
        </SpaceFileViewer>
      </SpaceDnd>
    </SpaceProvider>
  )
}

function SpaceFileViewer({ children }: { children: ReactNode }) {
  const { refreshFiles } = useSpace()
  return (
    <FileViewerHost onSaved={() => void refreshFiles()}>
      {children}
    </FileViewerHost>
  )
}

function Frame({ children }: { children: ReactNode }) {
  const t = useTranslations("know.space")
  const { space, isLoading, error } = useSpace()
  const [drawerOpen, setDrawerOpen] = useState(false)
  // Below 1024 px (a tablet, or a laptop with the app sidebar open) the page tree would leave the
  // content a narrow strip: it moves into the "Pages" sheet, as GROW's player does with its outline.
  const compact = useIsBelow(1024)
  // The layout (sidebar width, hidden or not) is kept in localStorage; it is stored in percent,
  // the group clamps it to the panel's 200-480 px and keeps the pixel size on window resizes.
  const layout = useDefaultLayout({
    id: "know-space-sidebar",
    storage: safeStorage(),
  })
  const sidebarRef = usePanelRef()
  const [hidden, setHidden] = useState(layout.defaultLayout?.sidebar === 0)
  // Where a press on the resize line started: a click that moved is a drag, not a toggle.
  const pressX = useRef<number | null>(null)
  // True while a button, click or Space opens/closes the tree: the panel's flex-grow transitions
  // (a drag never sets it, so drags stay instant) and the tree stays mounted and clipped.
  const [animating, setAnimating] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const animatingRef = useRef(false)
  const animate = (change: () => void) => {
    clearTimeout(timer.current)
    animatingRef.current = true
    setAnimating(true)
    change()
    timer.current = setTimeout(() => {
      animatingRef.current = false
      setAnimating(false)
    }, 250)
  }
  const hideTree = () => animate(() => sidebarRef.current?.collapse())
  const showTree = () =>
    animate(() => {
      sidebarRef.current?.expand()
      sidebarRef.current?.resize(readWidth())
    })
  const toggleTree = hidden ? showTree : hideTree

  if (isLoading) {
    return (
      <div className="flex flex-1">
        <div className="hidden w-72 shrink-0 flex-col gap-2 border-r p-3 lg:flex">
          <Skeleton className="h-9" />
          <Skeleton className="h-6 w-16" />
          <Skeleton className="h-7" />
          <Skeleton className="h-7" />
          <Skeleton className="h-7" />
        </div>
        <div className="flex-1 space-y-4 p-6">
          <Skeleton className="h-10 w-72" />
          <Skeleton className="h-4 w-96" />
        </div>
      </div>
    )
  }

  if (error || !space) {
    return (
      <Empty className="py-20">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileStackIcon />
          </EmptyMedia>
          <EmptyTitle>{t("notFound")}</EmptyTitle>
          <EmptyDescription>{error ?? t("notFoundBody")}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild variant="outline">
            <Link href="/know">{t("backToKnow")}</Link>
          </Button>
        </EmptyContent>
      </Empty>
    )
  }

  const content = (
    <div className="min-w-0 flex-1">
      {!compact && hidden && !animating && (
        // Zero height, so the button floats over the content instead of taking a row.
        <div className="sticky top-[calc(var(--header-height)+0.5rem)] z-[5] h-0">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon-sm"
                className="absolute left-2 size-8 bg-background [&_svg:not([class*='size-'])]:size-4"
                aria-label={t("showPages")}
                onClick={showTree}
              >
                <PanelLeftOpenIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">{t("showPages")}</TooltipContent>
          </Tooltip>
        </div>
      )}
      <div className="flex items-center gap-2 border-b px-4 py-2 lg:hidden">
        <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
          <SheetTrigger asChild>
            <Button variant="outline" size="sm">
              <PanelLeftIcon data-icon="inline-start" />
              {t("pages")}
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-72 p-0">
            <SheetHeader className="sr-only">
              <SheetTitle>{t("pages")}</SheetTitle>
              <SheetDescription>{t("pagesOfSpace")}</SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto pt-8">
              <SpaceSidebar onNavigate={() => setDrawerOpen(false)} />
            </div>
          </SheetContent>
        </Sheet>
      </div>
      {children}
    </div>
  )

  if (compact) return <div className="flex flex-1">{content}</div>

  return (
    // overflow visible on the group and its panels: the sidebar sticks to the viewport, which
    // any scrolling ancestor would break.
    <ResizablePanelGroup
      orientation="horizontal"
      className={cn(
        "h-auto flex-1",
        animating &&
          "motion-safe:[&>[data-slot=resizable-panel]]:transition-[flex-grow] motion-safe:[&>[data-slot=resizable-panel]]:duration-200 motion-safe:[&>[data-slot=resizable-panel]]:ease-out"
      )}
      style={{ overflow: "visible" }}
      defaultLayout={layout.defaultLayout}
      onLayoutChanged={layout.onLayoutChanged}
    >
      <ResizablePanel
        id="sidebar"
        panelRef={sidebarRef}
        collapsible
        collapsedSize={0}
        onResize={(size) => {
          setHidden(size.asPercentage === 0)
          // Intermediate widths of an animation are not the person's choice.
          if (
            !animatingRef.current &&
            size.inPixels >= 200 &&
            size.inPixels <= 480
          )
            saveWidth(size.inPixels)
        }}
        defaultSize="288px"
        minSize="200px"
        maxSize="480px"
        groupResizeBehavior="preserve-pixel-size"
        // Clipped while it animates; visible when open so the sticky aside works.
        style={{ overflow: animating ? "hidden" : "visible" }}
      >
        {/* A panel collapsed to 0 still paints its sticky child: render nothing once it is shut. */}
        {(!hidden || animating) && (
          <aside className="sticky top-(--header-height) h-[calc(100svh-var(--header-height))]">
            <SpaceSidebar onHide={hideTree} />
          </aside>
        )}
      </ResizablePanel>
      {/* Hidden: no line, it would sit under the app sidebar's rail and toggle that instead. */}
      {!hidden && !animating && (
        <ResizableHandle
          disableDoubleClick
          title={t("resizeHandleHide")}
          onPointerDown={(e) => {
            pressX.current = e.clientX
          }}
          onClick={(e) => {
            if (
              pressX.current !== null &&
              Math.abs(e.clientX - pressX.current) <= 3
            )
              toggleTree()
            pressX.current = null
          }}
          onKeyDown={(e) => {
            if (e.key === " ") {
              e.preventDefault()
              toggleTree()
            }
          }}
        />
      )}
      <ResizablePanel id="content" style={{ overflow: "visible" }}>
        {content}
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}
