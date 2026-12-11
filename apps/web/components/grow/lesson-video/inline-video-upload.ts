import { toast } from "sonner"
import { countVideos } from "@cluster/editor-schema"

import { getErrorMessage } from "@/lib/api"
import { acceptAttribute, uploadProblem } from "@/lib/documents/file-types"
import { growApi } from "@/lib/grow-api"
import { tPlain } from "@/lib/i18n/plain"
import type { VideoUploadHandler } from "@/lib/rich-text/slash-items"

/** Video blocks in one lesson (D4; the API refuses a sixth). */
export const MAX_LESSON_VIDEOS = 5

/** Opens the file picker; resolves with the chosen file, or null when the person closes it. */
function pickVideo(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input")
    input.type = "file"
    input.accept = acceptAttribute("video")
    input.addEventListener("change", () => resolve(input.files?.[0] ?? null))
    input.addEventListener("cancel", () => resolve(null))
    input.click()
  })
}

/**
 * `/video` in a lesson of `courseId`: picks a video, uploads it with progress in a toast (cancel
 * there), and returns the block's attributes. The browser asks before leaving mid-upload.
 */
export function inlineVideoUploader(courseId: string): VideoUploadHandler {
  return async (editor) => {
    if (countVideos(editor.getJSON()) >= MAX_LESSON_VIDEOS) {
      toast.error(
        tPlain("grow.inlineVideo.tooMany", { max: MAX_LESSON_VIDEOS })
      )
      return null
    }
    const file = await pickVideo()
    if (!file) return null
    const problem = uploadProblem("video", file)
    if (problem) {
      toast.error(problem)
      return null
    }

    const abort = new AbortController()
    const cancel = {
      label: tPlain("grow.inlineVideo.cancel"),
      onClick: () => abort.abort(),
    }
    const id = toast.loading(
      tPlain("grow.inlineVideo.uploading", { name: file.name, percent: 0 }),
      { action: cancel, duration: Infinity }
    )
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", warn)
    try {
      const video = await growApi.uploadInlineVideo(courseId, file, {
        signal: abort.signal,
        onProgress: (percent) =>
          toast.loading(
            percent < 1
              ? tPlain("grow.inlineVideo.uploading", {
                  name: file.name,
                  percent,
                })
              : tPlain("grow.inlineVideo.saving", { name: file.name }),
            { id, action: percent < 1 ? cancel : undefined }
          ),
      })
      toast.success(tPlain("grow.inlineVideo.uploaded"), {
        id,
        action: undefined,
        duration: 3000,
      })
      return video
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError")
        toast.dismiss(id)
      else
        toast.error(getErrorMessage(err), {
          id,
          action: undefined,
          duration: 6000,
        })
      return null
    } finally {
      window.removeEventListener("beforeunload", warn)
    }
  }
}
