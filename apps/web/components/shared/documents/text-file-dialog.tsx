"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import dynamic from "next/dynamic"
import { Copy, Download, Pencil } from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { Alert, AlertDescription } from "@/components/ui/alert"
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { StatusBadge } from "@/components/ui/status-badge"
import { getErrorCode, getErrorMessage } from "@/lib/api"
import { documentsApi } from "@/lib/documents/api"
import { fileTypeLabel } from "@/lib/documents/file-types"
import {
  TEXT_MAX_BYTES,
  decodeTextFile,
  editBlock,
  encodeTextFile,
  saveBlock,
  type TextFile,
} from "@/lib/documents/text-file"
import type {
  DocumentDetail,
  DocumentVersionCreated,
} from "@/lib/documents/types"
import { formatFileSize } from "@/lib/documents/utils"

import type { CodeFileViewProps } from "./code-file-view"

const Loading = () => (
  <Skeleton className="min-h-0 w-full shrink grow basis-[70dvh] rounded-lg" />
)

/** CodeMirror, downloaded the first time a text file opens. */
const CodeFileView = dynamic<CodeFileViewProps>(
  () => import("./code-file-view"),
  { ssr: false, loading: Loading }
)

export interface ViewedVersion {
  id: string
  version: number
  size: number
}

interface TextFileDialogProps {
  documentId: string
  /** The version the person opened; a card in a body may point at an older one. */
  version: ViewedVersion
  name: string
  mimetype: string
  /** It could not be shown here (too big, or the read failed): offer the download instead. */
  onUnavailable: (version: ViewedVersion) => void
  /** An edit was saved as a new version, now the current one. */
  onSaved?: (version: DocumentVersionCreated) => void
  onClose: () => void
}

/** The Navigation API, not in TypeScript's DOM types yet; older browsers lack it. */
type NavigateEvent = Event & { navigationType: string }
const navigationApi = () => (window as { navigation?: EventTarget }).navigation

/** What is on screen: a version of the file, and who may do what with it. */
interface Loaded {
  request: ViewedVersion
  version: ViewedVersion
  detail: DocumentDetail
  file: TextFile
}

/**
 * Reads a text or code file inside Cluster and, for who may write it, edits it: saving adds a
 * version on top of the one that was opened (docs/specs/know/code-files).
 */
export function TextFileDialog({
  documentId,
  version,
  name,
  mimetype,
  onUnavailable,
  onSaved,
  onClose,
}: TextFileDialogProps) {
  const t = useTranslations("documents.viewer")
  const te = useTranslations("editor")
  const tc = useTranslations("common")
  const [request, setRequest] = useState(version)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState("")
  /** Remounts the editor with the saved text when an edit is dropped. */
  const [editorKey, setEditorKey] = useState(0)
  const [saving, setSaving] = useState(false)
  /** Read at once: two Ctrl S in a row arrive before the state changes. */
  const busy = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState<"close" | "cancel" | "conflict" | null>(
    null
  )
  const unavailable = useRef(onUnavailable)
  const content = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    const load = async () => {
      if (request.size > TEXT_MAX_BYTES) throw new Error("too large to show")
      const [detail, bytes] = await Promise.all([
        documentsApi.get(documentId),
        documentsApi.readBytes(documentId, request.id),
      ])
      if (!alive) return
      const file = decodeTextFile(bytes)
      setLoaded({ request, version: request, detail, file })
      setText(file.text)
      setEditorKey((k) => k + 1)
    }
    load().catch(() => alive && unavailable.current(request))
    return () => {
      alive = false
    }
  }, [documentId, request])

  const ready = loaded?.request === request ? loaded : null
  const dirty = editing && !!ready && text !== ready.file.text
  const bytes = useMemo(
    () => (dirty ? encodeTextFile(text, ready!.file).byteLength : 0),
    [dirty, text, ready]
  )

  useEffect(() => {
    if (!dirty) return
    const ask = (e: Event) => {
      e.preventDefault()
      e.stopPropagation()
      setAsking((open) => open ?? "close")
    }
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    // The command menu opens over this dialog and can go anywhere.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) ask(e)
    }
    // Back and Forward. Browsers let a page stop only the first press.
    const onNavigate = (e: Event) => {
      const { navigationType } = e as NavigateEvent
      if (navigationType === "traverse" && e.cancelable) ask(e)
    }
    window.addEventListener("beforeunload", warn)
    window.addEventListener("keydown", onKey, true)
    navigationApi()?.addEventListener("navigate", onNavigate)
    return () => {
      window.removeEventListener("beforeunload", warn)
      window.removeEventListener("keydown", onKey, true)
      navigationApi()?.removeEventListener("navigate", onNavigate)
    }
  }, [dirty])

  const viewed = ready?.version ?? request
  const current = ready?.detail.currentVersion
  const blockedEdit = ready
    ? editBlock({
        canWrite: ready.detail.canWrite,
        formatEnabled: ready.detail.formatEnabled,
        isCurrent: current?.id === viewed.id,
        encoding: ready.file.encoding,
      })
    : "no-access"
  const blockedSave = saveBlock({
    saving,
    text,
    savedText: ready?.file.text ?? "",
    bytes,
  })
  const title = name || te("untitledFile")
  const meta = [
    fileTypeLabel(mimetype, name),
    formatFileSize(viewed.size),
    tc("version", { version: viewed.version }),
  ]
    .filter(Boolean)
    .join(" · ")

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(ready!.file.text)
      toast.success(t("copied"))
    } catch {
      toast.error(t("copyFailed"))
    }
  }

  /** Saves on top of the opened version, or of the current one when the person chose to. */
  const save = async (overwrite = false) => {
    if (!editing || !ready || busy.current || blockedSave) return
    busy.current = true
    setSaving(true)
    setError(null)
    try {
      const baseVersionId = overwrite
        ? (await documentsApi.get(documentId)).currentVersion.id
        : ready.version.id
      const created = await documentsApi.newVersion(
        documentId,
        new File([new Uint8Array(encodeTextFile(text, ready.file))], name, {
          type: mimetype,
        }),
        { baseVersionId }
      )
      setLoaded({
        ...ready,
        version: created,
        detail: { ...ready.detail, currentVersion: created },
        file: { ...ready.file, text, mixedEol: false },
      })
      toast.success(t("saved", { version: created.version }))
      onSaved?.(created)
    } catch (err) {
      if (getErrorCode(err) === "DOCUMENT_CHANGED") setAsking("conflict")
      else setError(getErrorMessage(err))
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  const stopEditing = () => {
    setEditing(false)
    setError(null)
    setText(ready!.file.text)
    setEditorKey((k) => k + 1)
  }

  const viewCurrent = async () => {
    try {
      const { currentVersion } = await documentsApi.get(documentId)
      setEditing(false)
      setError(null)
      setRequest({ ...currentVersion })
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  /** The questions open without a trigger, so Radix would leave the focus on the page behind. */
  const backToEditor = (event: Event) => {
    event.preventDefault()
    const editor = content.current?.querySelector<HTMLElement>(".cm-content")
    ;(editor ?? content.current)?.focus()
  }

  const leave = (how: "close" | "cancel") => {
    if (dirty) setAsking(how)
    else if (how === "close") onClose()
    else stopEditing()
  }

  return (
    <Dialog open onOpenChange={(o) => !o && leave("close")}>
      <DialogContent
        ref={content}
        className="flex flex-col overflow-hidden sm:max-w-5xl"
        onKeyDown={(e) => {
          if (
            !editing ||
            !(e.ctrlKey || e.metaKey) ||
            e.key.toLowerCase() !== "s"
          )
            return
          e.preventDefault()
          void save()
        }}
      >
        <DialogHeader className="min-w-0 pr-8">
          <DialogTitle className="truncate">{title}</DialogTitle>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <DialogDescription>{meta}</DialogDescription>
            {editing ? (
              <div className="flex flex-wrap items-center gap-2">
                {dirty ? (
                  <StatusBadge tone="warning" variant="dot" role="status">
                    {t("unsaved")}
                  </StatusBadge>
                ) : null}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={saving}
                  onClick={() => leave("cancel")}
                >
                  {tc("cancel")}
                </Button>
                <Button
                  size="sm"
                  disabled={blockedSave !== null}
                  onClick={() => void save()}
                >
                  {saving ? <Spinner /> : null}
                  {tc("save")}
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!ready}
                  onClick={() => void copy()}
                >
                  <Copy />
                  {t("copy")}
                </Button>
                <Button asChild size="sm" variant="outline">
                  <a
                    href={documentsApi.downloadUrl(documentId, viewed.id)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Download />
                    {te("download")}
                  </a>
                </Button>
                {blockedEdit === null ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setEditing(true)}
                  >
                    <Pencil />
                    {t("edit")}
                  </Button>
                ) : null}
              </div>
            )}
          </div>
          {blockedEdit === "format-disabled" || blockedEdit === "encoding" ? (
            <p className="text-sm text-muted-foreground">
              {t(blockedEdit === "encoding" ? "notUtf8" : "formatDisabled")}
            </p>
          ) : null}
          {editing && ready?.file.mixedEol ? (
            <p className="text-sm text-muted-foreground">{t("mixedEol")}</p>
          ) : null}
        </DialogHeader>

        {current && current.id !== viewed.id ? (
          <Alert>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
              {current.version > viewed.version
                ? t("olderVersion", { version: viewed.version })
                : t("notCurrentVersion", { version: viewed.version })}
              <Button
                size="sm"
                variant="outline"
                onClick={() => setRequest({ ...current })}
              >
                {t("viewCurrent")}
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}
        {error || (editing && blockedSave === "too-large") ? (
          <Alert variant="danger">
            <AlertDescription>{error ?? t("tooLarge")}</AlertDescription>
          </Alert>
        ) : null}

        {ready ? (
          <CodeFileView
            key={editorKey}
            name={title}
            text={ready.file.text}
            editable={editing}
            onChange={setText}
          />
        ) : (
          <Loading />
        )}

        <AlertDialog
          open={asking === "close" || asking === "cancel"}
          onOpenChange={(open) => !open && setAsking(null)}
        >
          <AlertDialogContent onCloseAutoFocus={backToEditor}>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("discardTitle")}</AlertDialogTitle>
              <AlertDialogDescription>
                {t("discardBody")}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("keepEditing")}</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={asking === "close" ? onClose : stopEditing}
              >
                {t("discard")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog
          open={asking === "conflict"}
          onOpenChange={(open) => !open && setAsking(null)}
        >
          <AlertDialogContent
            className="data-[size=default]:sm:max-w-lg"
            onCloseAutoFocus={backToEditor}
          >
            <AlertDialogHeader>
              <AlertDialogTitle>{t("conflictTitle")}</AlertDialogTitle>
              <AlertDialogDescription>
                {t("conflictBody")}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("keepEditing")}</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => void viewCurrent()}
              >
                {t("discardAndView")}
              </AlertDialogAction>
              <AlertDialogAction onClick={() => void save(true)}>
                {t("overwrite")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  )
}
