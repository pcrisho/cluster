import type { ReactNode } from "react"
import type { Editor, Range } from "@tiptap/core"
import { toast } from "sonner"
import {
  CheckSquareIcon,
  ChevronRightIcon,
  CodeIcon,
  FilePlus2Icon,
  FileTextIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  ImageIcon,
  InfoIcon,
  Link2Icon,
  ListIcon,
  ListOrderedIcon,
  ShapesIcon,
  MinusIcon,
  MonitorPlayIcon,
  QuoteIcon,
  TableIcon,
  TextIcon,
  VideoIcon,
} from "lucide-react"

import {
  acceptAttribute,
  uploadProblem,
  type FileGroup,
} from "@/lib/documents/file-types"
import type { FileCardAttrs } from "@/lib/rich-text/extensions/file-card-extension"
import { pageSlashCommands } from "@/lib/rich-text/page-mentions-config"
import { EMBED_SLASH_TERMS } from "@/lib/rich-text/embeds"
import { getErrorMessage } from "@/lib/api"
import { tPlain } from "@/lib/i18n/plain"

export type FileUploadHandler = (file: File) => Promise<FileCardAttrs>
/** Uploads an image and returns the storage key the `image` node stores as `src`. */
export type ImageUploadHandler = (file: File) => Promise<string>
/** Creates an embedded whiteboard and returns its id (null when it failed and was reported). */
export type WhiteboardCreateHandler = () => Promise<string | null>
/** Attributes of a `video` block (GROW lessons): the uploaded file. */
export interface VideoBlockAttrs {
  key: string
  name: string
  size: number
}
/** Picks and uploads a video for a lesson's text (null when cancelled or refused, already reported). */
export type VideoUploadHandler = (
  editor: Editor
) => Promise<VideoBlockAttrs | null>

export interface SlashItem {
  title: string
  description: string
  searchTerms: string[]
  icon: ReactNode
  command: (props: { editor: Editor; range: Range }) => void
}

export interface SlashItemOptions {
  onFileUpload?: FileUploadHandler
  fileGroups?: readonly FileGroup[]
  onImageUpload?: ImageUploadHandler
  canCreatePage?: boolean
  pageMentions?: boolean
  onCreateWhiteboard?: WhiteboardCreateHandler
  onUploadVideo?: VideoUploadHandler
}

/**
 * The `/` menu items, in the current language (build them when the menu opens). "Image",
 * "File", "Subpage" and "Link to page" are only offered when the host supports them.
 */
export function getSlashItems(opts: SlashItemOptions = {}): SlashItem[] {
  const {
    onFileUpload,
    fileGroups,
    onImageUpload,
    canCreatePage,
    pageMentions,
    onCreateWhiteboard,
    onUploadVideo,
  } = opts
  const pageCmds = pageSlashCommands({ pageMentions, canCreatePage })
  return [
    {
      title: tPlain("editor.slash.text"),
      description: tPlain("editor.slash.textHint"),
      searchTerms: ["p", "paragraph"],
      icon: <TextIcon size={18} />,
      command: ({ editor, range }) => {
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .toggleNode("paragraph", "paragraph")
          .run()
      },
    },
    ...(pageCmds.subpage
      ? [
          {
            title: tPlain("editor.slash.subpage"),
            description: tPlain("editor.slash.subpageHint"),
            searchTerms: [
              "page",
              "pagina",
              "subpage",
              "subpagina",
              "new",
              "nueva",
              "create",
              "crear",
            ],
            icon: <FilePlus2Icon size={18} />,
            command: ({ editor, range }: { editor: Editor; range: Range }) => {
              editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent("[[")
                .run()
            },
          },
        ]
      : []),
    ...(pageCmds.linkPage
      ? [
          {
            title: tPlain("editor.slash.linkPage"),
            description: tPlain("editor.slash.linkPageHint"),
            searchTerms: [
              "link",
              "enlace",
              "enlazar",
              "mention",
              "mencionar",
              "wiki",
              "page",
              "pagina",
            ],
            icon: <Link2Icon size={18} />,
            command: ({ editor, range }: { editor: Editor; range: Range }) => {
              editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent("[[")
                .run()
            },
          },
        ]
      : []),
    ...(onUploadVideo
      ? [
          {
            title: tPlain("grow.inlineVideo.slashTitle"),
            description: tPlain("grow.inlineVideo.slashDescription"),
            searchTerms: ["video", "mp4", "webm", "upload", "subir", "clip"],
            icon: <VideoIcon size={18} />,
            command: ({ editor, range }: { editor: Editor; range: Range }) => {
              editor.chain().focus().deleteRange(range).run()
              const at = range.from
              void onUploadVideo(editor).then((attrs) => {
                if (!attrs || editor.isDestroyed) return
                editor
                  .chain()
                  .insertContentAt(
                    Math.min(at, editor.state.doc.content.size),
                    { type: "video", attrs }
                  )
                  .run()
              })
            },
          },
        ]
      : []),
    ...(onCreateWhiteboard
      ? [
          {
            title: tPlain("know.whiteboard.slashTitle"),
            description: tPlain("know.whiteboard.slashDescription"),
            searchTerms: [
              "excalidraw",
              "pizarra",
              "board",
              "whiteboard",
              "diagram",
              "diagrama",
              "draw",
              "dibujar",
            ],
            icon: <ShapesIcon size={18} />,
            command: ({ editor, range }: { editor: Editor; range: Range }) => {
              editor.chain().focus().deleteRange(range).run()
              const at = range.from
              void onCreateWhiteboard().then((whiteboardId) => {
                if (!whiteboardId || editor.isDestroyed) return
                editor
                  .chain()
                  .insertContentAt(
                    Math.min(at, editor.state.doc.content.size),
                    {
                      type: "whiteboard",
                      attrs: {
                        whiteboardId,
                        title: "",
                        height: 400,
                        previewRevision: 0,
                      },
                    }
                  )
                  .run()
              })
            },
          },
        ]
      : []),
    ...(onImageUpload
      ? [
          {
            title: tPlain("editor.slash.image"),
            description: tPlain("editor.slash.imageHint"),
            searchTerms: ["image", "images", "picture", "photo", "upload"],
            icon: <ImageIcon size={18} />,
            command: ({ editor, range }: { editor: Editor; range: Range }) => {
              openFilePicker(editor, range, acceptAttribute("image"), (file) =>
                uploadImageFromFile(file, editor, onImageUpload)
              )
            },
          },
        ]
      : []),
    ...(onFileUpload
      ? [
          {
            title: tPlain("editor.slash.file"),
            description: tPlain("editor.slash.fileHint"),
            searchTerms: [
              "file",
              "files",
              "attach",
              "attachment",
              "document",
              "pdf",
              "upload",
            ],
            icon: <FileTextIcon size={18} />,
            command: ({ editor, range }: { editor: Editor; range: Range }) => {
              openFilePicker(
                editor,
                range,
                acceptAttribute("attachment", fileGroups),
                (file) =>
                  uploadFileCardFromFile(file, editor, onFileUpload, fileGroups)
              )
            },
          },
        ]
      : []),
    {
      title: tPlain("editor.slash.embed"),
      description: tPlain("editor.slash.embedHint"),
      searchTerms: EMBED_SLASH_TERMS,
      icon: <MonitorPlayIcon size={18} />,
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).openEmbedDialog().run(),
    },
    {
      title: tPlain("editor.slash.h1"),
      description: tPlain("editor.slash.h1Hint"),
      searchTerms: ["title", "big", "large"],
      icon: <Heading1Icon size={18} />,
      command: ({ editor, range }) => {
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .setNode("heading", { level: 1 })
          .run()
      },
    },
    {
      title: tPlain("editor.slash.h2"),
      description: tPlain("editor.slash.h2Hint"),
      searchTerms: ["subtitle", "medium"],
      icon: <Heading2Icon size={18} />,
      command: ({ editor, range }) => {
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .setNode("heading", { level: 2 })
          .run()
      },
    },
    {
      title: tPlain("editor.slash.h3"),
      description: tPlain("editor.slash.h3Hint"),
      searchTerms: ["subtitle", "small"],
      icon: <Heading3Icon size={18} />,
      command: ({ editor, range }) => {
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .setNode("heading", { level: 3 })
          .run()
      },
    },
    {
      title: tPlain("editor.slash.bullets"),
      description: tPlain("editor.slash.bulletsHint"),
      searchTerms: ["unordered", "point"],
      icon: <ListIcon size={18} />,
      command: ({ editor, range }) => {
        editor.chain().focus().deleteRange(range).toggleBulletList().run()
      },
    },
    {
      title: tPlain("editor.slash.numbered"),
      description: tPlain("editor.slash.numberedHint"),
      searchTerms: ["ordered"],
      icon: <ListOrderedIcon size={18} />,
      command: ({ editor, range }) => {
        editor.chain().focus().deleteRange(range).toggleOrderedList().run()
      },
    },
    {
      title: tPlain("editor.slash.todo"),
      description: tPlain("editor.slash.todoHint"),
      searchTerms: ["todo", "task", "list", "check", "checkbox"],
      icon: <CheckSquareIcon size={18} />,
      command: ({ editor, range }) => {
        editor.chain().focus().deleteRange(range).toggleTaskList().run()
      },
    },
    {
      title: tPlain("editor.slash.callout"),
      description: tPlain("editor.slash.calloutHint"),
      searchTerms: ["callout", "aviso", "nota", "note", "info", "alert", "tip"],
      icon: <InfoIcon size={18} />,
      command: ({ editor, range }) =>
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .setCallout({ tone: "info" })
          .run(),
    },
    {
      title: tPlain("editor.slash.toggle"),
      description: tPlain("editor.slash.toggleHint"),
      searchTerms: [
        "toggle",
        "desplegable",
        "acordeon",
        "details",
        "collapse",
        "expand",
      ],
      icon: <ChevronRightIcon size={18} />,
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).setDetails().run(),
    },
    {
      title: tPlain("editor.slash.table"),
      description: tPlain("editor.slash.tableHint"),
      searchTerms: ["table", "tabla", "grid", "columns", "rows", "matriz"],
      icon: <TableIcon size={18} />,
      command: ({ editor, range }) =>
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
          .run(),
    },
    {
      title: tPlain("editor.slash.divider"),
      description: tPlain("editor.slash.dividerHint"),
      searchTerms: ["divider", "divisor", "linea", "line", "hr", "separator"],
      icon: <MinusIcon size={18} />,
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).setHorizontalRule().run(),
    },
    {
      title: tPlain("editor.slash.quote"),
      description: tPlain("editor.slash.quoteHint"),
      searchTerms: ["blockquote"],
      icon: <QuoteIcon size={18} />,
      command: ({ editor, range }) =>
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .toggleNode("paragraph", "paragraph")
          .toggleBlockquote()
          .run(),
    },
    {
      title: tPlain("editor.slash.code"),
      description: tPlain("editor.slash.codeHint"),
      searchTerms: ["codeblock"],
      icon: <CodeIcon size={18} />,
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).toggleCodeBlock().run(),
    },
  ]
}

function openFilePicker(
  editor: Editor,
  range: Range,
  accept: string,
  onFile: (file: File) => void
) {
  editor.chain().focus().deleteRange(range).run()

  const input = document.createElement("input")
  input.type = "file"
  input.accept = accept
  input.style.display = "none"
  document.body.appendChild(input)
  input.addEventListener("change", () => {
    const file = input.files?.[0]
    if (file) onFile(file)
    input.remove()
  })
  input.addEventListener("cancel", () => {
    input.remove()
  })
  input.click()
}

async function uploadFileCardFromFile(
  file: File,
  editor: Editor,
  onUpload: FileUploadHandler,
  groups?: readonly FileGroup[]
) {
  const problem = uploadProblem("attachment", file, groups)
  if (problem) {
    toast.error(problem)
    return
  }
  try {
    const attrs = await onUpload(file)
    editor
      .chain()
      .focus()
      .insertContentAt(editor.state.selection.from, { type: "fileCard", attrs })
      .run()
  } catch (err) {
    toast.error(
      err instanceof Error
        ? getErrorMessage(err)
        : tPlain("editor.slash.uploadFileFailed")
    )
  }
}

async function uploadImageFromFile(
  file: File,
  editor: Editor,
  onUpload: ImageUploadHandler
) {
  const problem = uploadProblem("image", file)
  if (problem) {
    toast.error(problem)
    return
  }
  try {
    const src = await onUpload(file)
    editor
      .chain()
      .focus()
      .insertContentAt(editor.state.selection.from, {
        type: "image",
        attrs: { src, alt: file.name },
      })
      .run()
  } catch (err) {
    toast.error(
      err instanceof Error
        ? getErrorMessage(err)
        : tPlain("editor.slash.uploadImageFailed")
    )
  }
}
