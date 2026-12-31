"use client"

import { useCallback, useRef, useState } from "react"
import { toast } from "sonner"
import { useTranslations } from "next-intl"

import { getErrorMessage } from "@/lib/api"
import { documentsApi, type DocumentOwner } from "@/lib/documents/api"
import { uploadProblem } from "@/lib/documents/file-types"
import { useFileGroups } from "@/lib/documents/use-file-groups"
import {
  UPLOAD_BATCH_MAX,
  runUploads,
  type UploadEntry,
} from "@/lib/documents/upload-queue"

/**
 * Uploads several files to a page or the space root, a few at a time, keeping a status per file.
 * A file the catalog refuses fails at once without a request; `onUploaded` runs after each one.
 */
export function useFileUploads(owner: DocumentOwner, onUploaded: () => void) {
  const t = useTranslations("know.content")
  const [entries, setEntries] = useState<UploadEntry[]>([])
  const files = useRef(new Map<string, File>())
  const { kind, id } = owner
  const groups = useFileGroups()

  const patch = useCallback(
    (entryId: string, change: Partial<UploadEntry>) =>
      setEntries((list) =>
        list.map((e) => (e.id === entryId ? { ...e, ...change } : e))
      ),
    []
  )

  const run = useCallback(
    async (ids: string[]) => {
      await runUploads(
        ids,
        async (entryId) => {
          await documentsApi.create({ kind, id }, files.current.get(entryId)!)
        },
        {
          onStart: (entryId) => patch(entryId, { status: "uploading" }),
          onDone: (entryId) => {
            patch(entryId, { status: "done" })
            files.current.delete(entryId)
            onUploaded()
          },
          onFail: (entryId, error) =>
            patch(entryId, { status: "failed", error: getErrorMessage(error) }),
        }
      )
    },
    [kind, id, patch, onUploaded]
  )

  const start = useCallback(
    (picked: File[]) => {
      if (picked.length === 0) return
      if (picked.length > UPLOAD_BATCH_MAX)
        toast.warning(t("tooMany", { max: UPLOAD_BATCH_MAX }))
      const added: UploadEntry[] = picked
        .slice(0, UPLOAD_BATCH_MAX)
        .map((file) => {
          const entryId = crypto.randomUUID()
          files.current.set(entryId, file)
          const problem = uploadProblem("attachment", file, groups)
          return problem
            ? {
                id: entryId,
                name: file.name,
                status: "failed",
                error: problem,
                retryable: false,
              }
            : { id: entryId, name: file.name, status: "queued" }
        })
      // Finished entries from an earlier batch make room for the new one.
      setEntries((list) => [
        ...list.filter((e) => e.status !== "done"),
        ...added,
      ])
      void run(added.filter((e) => e.status === "queued").map((e) => e.id))
    },
    [run, t, groups]
  )

  const retry = useCallback(
    (entryId: string) => {
      const file = files.current.get(entryId)
      if (!file) return
      const problem = uploadProblem("attachment", file, groups)
      if (problem) return
      patch(entryId, { status: "queued", error: undefined })
      void run([entryId])
    },
    [patch, run, groups]
  )

  const clear = useCallback(() => {
    setEntries((list) => {
      const kept = list.filter(
        (e) => e.status === "queued" || e.status === "uploading"
      )
      const keep = new Set(kept.map((e) => e.id))
      for (const key of files.current.keys())
        if (!keep.has(key)) files.current.delete(key)
      return kept
    })
  }, [])

  return { entries, start, retry, clear }
}
