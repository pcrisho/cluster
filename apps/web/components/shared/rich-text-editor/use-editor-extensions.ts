import { useInsertionEffect, useMemo, useRef, useState } from "react"
import type { AnyExtension, Extensions as TiptapExtensions } from "@tiptap/core"

import {
  getClientEditorExtensions,
  type PageMentionsConfig,
} from "@/lib/rich-text/extensions-client"
import type { VideoUploadHandler } from "@/lib/rich-text/slash-items"
import type { FileGroup } from "@/lib/documents/file-types"

export interface EditorCallbacks {
  /**
   * Image upload (paste / drop). The callback returns the storage key of the
   * uploaded image. When omitted, the editor still allows drag/drop of images
   * but the upload will fail gracefully.
   */
  onImageUpload?: (file: File) => Promise<string>
  /**
   * Document upload. The callback returns the data needed to
   * insert a `fileCard` node. When omitted, `/file` slash
   * commands and file paste are disabled.
   */
  onFileUpload?: (file: File) => Promise<{
    documentId: string
    versionId: string
    name: string
    mimetype: string
    size: number
    versionNumber: number
  }>
  /** The code file groups `onFileUpload` accepts besides documents (`useFileGroups`). Fixed at mount. */
  fileGroups?: readonly FileGroup[]
  /**
   * In-body page creation. Called when the user types `/page`
   * or `[[Title]]`. The host component is expected to open a
   * dialog and create the page, then return the created
   * page's data so the editor can insert a `pageMention` to it.
   */
  onCreatePage?: (proposedTitle: string) => Promise<{
    id: string
    title: string
    spaceId: string
    spaceName: string
  } | null>
  /**
   * Embedded whiteboards (KNOW pages): the node with its view, and how to create a board. The
   * editor itself never imports KNOW; the page hands both in.
   */
  whiteboard?: {
    node: AnyExtension
    create: () => Promise<string | null>
  }
  /**
   * Video blocks (GROW lessons): the node with its view and, when editing, the upload behind `/video`.
   * Fixed at mount, like the whiteboard.
   */
  lessonVideo?: {
    node: AnyExtension
    upload?: VideoUploadHandler
  }
}

interface UseEditorExtensionsOptions extends EditorCallbacks {
  placeholder?: string
  /** Appended to the default set. */
  extra?: TiptapExtensions
  collaborative?: boolean
  /** The `@`/`[[` popup that links KNOW pages; default on. */
  pageMentions?: PageMentionsConfig
}

/**
 * The client extension list, built once per `placeholder`/`extra`/`collaborative`. Which callbacks
 * exist is fixed at mount (it decides which plugins are installed); their latest version is read
 * through refs so a parent re-render never rebuilds the editor.
 */
export function useEditorExtensions({
  placeholder,
  extra,
  collaborative,
  pageMentions,
  onImageUpload,
  onFileUpload,
  fileGroups,
  onCreatePage,
  whiteboard,
  lessonVideo,
}: UseEditorExtensionsOptions): TiptapExtensions {
  // Fixed at mount like the other callbacks: it decides the node view and the slash item.
  const [board] = useState(whiteboard)
  const [video] = useState(lessonVideo)
  const [groups] = useState(fileGroups)
  const [has] = useState({
    image: !!onImageUpload,
    file: !!onFileUpload,
    page: !!onCreatePage,
  })
  const imageRef = useRef(onImageUpload)
  const fileRef = useRef(onFileUpload)
  const pageRef = useRef(onCreatePage)
  useInsertionEffect(() => {
    imageRef.current = onImageUpload
    fileRef.current = onFileUpload
    pageRef.current = onCreatePage
  }, [onImageUpload, onFileUpload, onCreatePage])

  const pmEnabled = pageMentions !== false
  const pmPublishedOnly =
    typeof pageMentions === "object" && Boolean(pageMentions.publishedOnly)
  const pmOpenInNewTab =
    typeof pageMentions === "object" && Boolean(pageMentions.openInNewTab)

  return useMemo(
    () =>
      // The refs are read only when the editor calls the callbacks (events), never during render.
      // eslint-disable-next-line react-hooks/refs
      getClientEditorExtensions({
        onImageUpload: has.image
          ? (file) => imageRef.current!(file)
          : undefined,
        onFileUpload: has.file ? (file) => fileRef.current!(file) : undefined,
        fileGroups: groups,
        onCreatePage: has.page ? (title) => pageRef.current!(title) : undefined,
        whiteboard: board,
        lessonVideo: video,
        placeholder,
        extra,
        collaborative,
        pageMentions: pmEnabled
          ? { publishedOnly: pmPublishedOnly, openInNewTab: pmOpenInNewTab }
          : false,
      }),
    [
      placeholder,
      extra,
      collaborative,
      pmEnabled,
      pmPublishedOnly,
      pmOpenInNewTab,
      has,
      board,
      video,
      groups,
    ]
  )
}
