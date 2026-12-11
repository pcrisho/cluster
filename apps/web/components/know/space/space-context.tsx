"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"

import { documentsApi } from "@/lib/documents/api"
import type { DocumentListItem } from "@/lib/documents/types"
import { applyMove, type MoveTarget } from "@/lib/page-tree"
import { knowApi, type PageTreeNode, type Space } from "@/lib/know-api"
import { canEditSpace, canManageSpace } from "@/lib/know-roles"
import { seedPageMentions } from "@/lib/rich-text/page-mention-store"
import { tPlain } from "@/lib/i18n/plain"

interface SpaceState {
  spaceId: string
  /** Null until loaded, and when the space is missing or hidden. */
  space: Space | null
  pages: PageTreeNode[]
  /** Every file of the space (its own and its pages'), for the tree and "Contents". */
  files: DocumentListItem[]
  /** Refetch only the files (after an upload, a move, a delete, a `/file` in the editor). */
  refreshFiles: () => Promise<void>
  /** Show a file under its new page (null: the space root) at once, then ask the API; rolls back and throws if it refuses. */
  moveFile: (id: string, pageId: string | null) => Promise<void>
  isLoading: boolean
  error: string | null
  /** Refetch the space and its page tree without going back to the loading state. */
  refresh: () => Promise<void>
  /** Refetch only the page tree; a response older than a local move is dropped. */
  refreshTree: () => Promise<void>
  /** Show a move at once; returns `undo` (puts the previous tree back) and `done` (the request settled). */
  movePageLocal: (
    id: string,
    target: MoveTarget
  ) => { undo: () => void; done: () => void }
  /** Show a title typed live in the tree and breadcrumb; a later fetch overwrites it with the saved one. */
  renamePageLocal: (id: string, title: string) => void
  /** What the API says the signed-in user can do here. */
  canEdit: boolean
  canManage: boolean
}

const SpaceContext = createContext<SpaceState | null>(null)

/** One fetch of the space and its tree, shared by the sidebar, the space home and every page. */
export function SpaceProvider({
  spaceId,
  children,
}: {
  spaceId: string
  children: ReactNode
}) {
  const [space, setSpace] = useState<Space | null>(null)
  const [pages, setPagesState] = useState<PageTreeNode[]>([])
  const [files, setFilesState] = useState<DocumentListItem[]>([])
  // The latest files, so a move can hand back what to restore without waiting for a render.
  const filesRef = useRef(files)
  const setFiles = useCallback((next: DocumentListItem[]) => {
    filesRef.current = next
    setFilesState(next)
  }, [])
  const filesSeq = useRef(0)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Bumped by every tree fetch and local move: a response is applied only if nothing newer started.
  // The latest tree, so a move can hand back what to restore without waiting for a render.
  const pagesRef = useRef(pages)
  const setPages = useCallback((next: PageTreeNode[]) => {
    pagesRef.current = next
    setPagesState(next)
  }, [])
  const treeSeq = useRef(0)
  // Moves whose request has not settled: no fetched tree is applied meanwhile (it may predate the move).
  const movesInFlight = useRef(0)

  const refresh = useCallback(async () => {
    const seq = ++treeSeq.current
    try {
      const [spaceResult, treeResult] = await Promise.all([
        knowApi.getSpace(spaceId),
        knowApi.getPageTree(spaceId),
      ])
      setSpace(spaceResult.data)
      if (seq === treeSeq.current && !movesInFlight.current)
        setPages(treeResult.data)
      setError(null)
    } catch {
      setError(tPlain("know.space.notFoundBody"))
    } finally {
      setIsLoading(false)
    }
  }, [spaceId, setPages])

  // A response older than one asked later is dropped.
  const refreshFiles = useCallback(async () => {
    const seq = ++filesSeq.current
    try {
      const result = await documentsApi.listSpaceFiles(spaceId)
      if (seq === filesSeq.current) setFiles(result.data)
    } catch {
      // keep what is shown; the next refresh corrects it
    }
  }, [spaceId, setFiles])

  const moveFile = useCallback(
    async (id: string, pageId: string | null) => {
      const previous = filesRef.current
      filesSeq.current++
      setFiles(
        previous.map((f) =>
          f.id === id ? { ...f, pageId, spaceId: pageId ? null : spaceId } : f
        )
      )
      try {
        await documentsApi.move(id, pageId)
      } catch (err) {
        filesSeq.current++
        setFiles(previous)
        throw err
      }
      void refreshFiles()
    },
    [spaceId, refreshFiles, setFiles]
  )

  const refreshTree = useCallback(async () => {
    const seq = ++treeSeq.current
    try {
      const result = await knowApi.getPageTree(spaceId)
      if (seq === treeSeq.current && !movesInFlight.current)
        setPages(result.data)
    } catch {
      // keep what is shown; the next refresh corrects it
    }
  }, [spaceId, setPages])

  const movePageLocal = useCallback(
    (id: string, target: MoveTarget) => {
      const previous = pagesRef.current
      treeSeq.current++
      movesInFlight.current++
      const next = applyMove(previous, id, target)
      setPages(next)
      return {
        undo: () => {
          treeSeq.current++
          setPages(previous)
        },
        /** Call once the move request has settled, before refetching the tree. */
        done: () => {
          movesInFlight.current--
        },
      }
    },
    [setPages]
  )

  // Does not bump treeSeq: a fetch in flight still lands, and carries the saved title.
  const renamePageLocal = useCallback(
    (id: string, title: string) => {
      if (pagesRef.current.find((p) => p.id === id)?.title === title) return
      setPages(pagesRef.current.map((p) => (p.id === id ? { ...p, title } : p)))
    },
    [setPages]
  )

  useEffect(() => {
    Promise.resolve().then(refresh)
    Promise.resolve().then(refreshFiles)
  }, [refresh, refreshFiles])

  const value = useMemo<SpaceState>(
    () => ({
      spaceId,
      space,
      pages,
      files,
      refreshFiles,
      moveFile,
      isLoading,
      error,
      refresh,
      refreshTree,
      movePageLocal,
      renamePageLocal,
      canEdit: canEditSpace(space?.myRole),
      canManage: canManageSpace(space?.myRole),
    }),
    [
      spaceId,
      space,
      pages,
      files,
      refreshFiles,
      moveFile,
      isLoading,
      error,
      refresh,
      refreshTree,
      movePageLocal,
      renamePageLocal,
    ]
  )

  useEffect(() => {
    if (space && pages.length > 0) {
      seedPageMentions(spaceId, space.name, pages)
    }
  }, [spaceId, space, pages])

  return <SpaceContext.Provider value={value}>{children}</SpaceContext.Provider>
}

export function useSpace(): SpaceState {
  const value = useContext(SpaceContext)
  if (!value) throw new Error("useSpace must be used inside a SpaceProvider")
  return value
}
