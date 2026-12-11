"use client"

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type SyntheticEvent,
} from "react"
import { collectVideoKeys } from "@cluster/editor-schema"
import { DownloadIcon, ExternalLinkIcon, FileIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { useAuth } from "@/lib/auth-context"
import type { LessonContent, LessonFile } from "@/lib/grow-api"
import { getImageUrl } from "@/lib/images"
import { serializeRichText } from "@/lib/rich-text/content"
import { Button } from "@/components/ui/button"
import { RichTextEditor } from "@/components/shared/rich-text-editor/RichTextEditor"
import { READ_ONLY_LESSON_VIDEO } from "@/components/grow/lesson-video/lesson-video-block"

const size = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${Math.round(bytes / 1024)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`

/** What unlocks "Mark as complete" for each kind of lesson (D14), shown under the button until then. */
export const READY_HINT = {
  text: "readyText",
  video: "readyVideo",
  link: "readyLink",
  files: "readyFiles",
} as const satisfies Record<
  LessonContent["kind"],
  "readyText" | "readyVideo" | "readyLink" | "readyFiles"
>

/** The hint for `content`: a lesson with videos and text waits for both (inline-video D3). */
export function readyHint(content: LessonContent) {
  const both =
    (content.kind === "text" && collectVideoKeys(content.doc).size > 0) ||
    (content.kind === "video" && content.doc != null)
  return both ? "readyVideoAndText" : READY_HINT[content.kind]
}

/** Share of an uploaded video that counts as watched (D14; owner, 2026-11-02). */
const WATCHED = 0.9

/**
 * A lesson's content, read-only. `onReady` fires once the learner has been through it: the end of
 * the text came into view (at once if it fits), 90 % of an uploaded video played, a linked video's
 * frame loaded or opened in a new tab, or a file was opened.
 */
export function LessonView({
  content,
  title,
  onReady,
}: {
  content: LessonContent
  title: string
  onReady: () => void
}) {
  const t = useTranslations("grow.lessonView")
  if (content.kind === "text")
    return <TextLesson doc={content.doc} onReady={onReady} />
  if (content.kind === "video")
    return (
      <VideoLesson
        key={content.video.key}
        video={content.video}
        doc={content.doc}
        title={title}
        onReady={onReady}
      />
    )
  if (content.kind === "link")
    return (
      <div className="flex flex-col gap-3">
        {content.embedUrl ? (
          <div className="aspect-video overflow-hidden rounded-lg border bg-muted">
            <iframe
              src={content.embedUrl}
              title={title}
              className="size-full"
              loading="lazy"
              sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
              allow="fullscreen; picture-in-picture; encrypted-media"
              allowFullScreen
              onLoad={onReady}
            />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("videoUnavailable")}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <Button asChild variant="outline" size="sm">
            <a
              href={content.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onReady}
            >
              <ExternalLinkIcon data-icon="inline-start" />
              {t("openInNewTab")}
            </a>
          </Button>
          {t("videoHelp")}
        </div>
      </div>
    )
  return (
    <ul className="flex flex-col divide-y rounded-lg border">
      {content.files.map((file) => (
        <li key={file.key} className="flex items-center gap-3 p-3">
          <FileIcon
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{file.name}</div>
            <div className="text-xs text-muted-foreground">
              {size(file.size)}
            </div>
          </div>
          <Button asChild variant="outline" size="sm">
            <a
              href={getImageUrl(file.key) ?? "#"}
              download={file.name}
              onClick={onReady}
            >
              <DownloadIcon data-icon="inline-start" />
              {t("download")}
            </a>
          </Button>
        </li>
      ))}
    </ul>
  )
}

/** Played from /files with byte ranges; ready once 90 % of it played (seeking there counts too, as D14 is browser-only). */
function VideoLesson({
  video,
  doc,
  title,
  onReady,
}: {
  video: LessonFile
  doc?: unknown
  title: string
  onReady: () => void
}) {
  const t = useTranslations("grow.lessonView")
  const [failed, setFailed] = useState(false)
  // The text under the video (if any) must be read too (inline-video D3).
  const parts = useRef({ video: false, text: doc == null, done: false })
  const url = getImageUrl(video.key) ?? undefined
  const ready = useRef(onReady)
  useEffect(() => {
    ready.current = onReady
  }, [onReady])

  const settle = useCallback(() => {
    const p = parts.current
    if (p.done || !p.video || !p.text) return
    p.done = true
    ready.current()
  }, [])
  const textRead = useCallback(() => {
    parts.current.text = true
    settle()
  }, [settle])

  const check = (e: SyntheticEvent<HTMLVideoElement>) => {
    if (!watched(e.currentTarget)) return
    parts.current.video = true
    settle()
  }

  return (
    <div className="flex flex-col gap-3">
      <video
        src={url}
        controls
        preload="metadata"
        playsInline
        aria-label={title}
        className="aspect-video w-full rounded-lg border bg-black"
        onTimeUpdate={check}
        onEnded={check}
        onError={() => setFailed(true)}
      />
      {failed && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          {t("videoCannotPlay")}
          <Button asChild variant="outline" size="sm">
            <a href={url ?? "#"} download={video.name}>
              <DownloadIcon data-icon="inline-start" />
              {t("download")}
            </a>
          </Button>
        </div>
      )}
      {doc != null && <TextLesson doc={doc} onReady={textRead} />}
    </div>
  )
}

const watched = (video: HTMLVideoElement) =>
  video.duration > 0 && video.currentTime >= video.duration * WATCHED

/**
 * Ready once the end of the text came into view (at once if it fits) and every video block in it
 * played to 90 % (inline-video D3). Video events do not bubble: the container listens in the
 * capture phase.
 */
function TextLesson({ doc, onReady }: { doc: unknown; onReady: () => void }) {
  const { user } = useAuth()
  const hasKnow = user?.modules.includes("KNOW") ?? false
  const [initial] = useState(() => serializeRichText(doc))
  const videos = useMemo(() => collectVideoKeys(doc), [doc])
  const box = useRef<HTMLDivElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const ready = useRef(onReady)
  useEffect(() => {
    ready.current = onReady
  }, [onReady])

  useEffect(() => {
    const container = box.current
    const sentinel = end.current
    if (!container || !sentinel) return
    const seen = new Set<string>()
    let reachedEnd = false
    let done = false
    const settle = () => {
      if (done || !reachedEnd || seen.size < videos.size) return
      done = true
      ready.current()
    }
    const onVideo = (e: Event) => {
      const video = e.target
      if (!(video instanceof HTMLVideoElement) || !watched(video)) return
      const key = video.dataset.videoKey
      if (key && videos.has(key)) seen.add(key)
      settle()
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          reachedEnd = true
          observer.disconnect()
          settle()
        }
      },
      // The sticky action bar covers the bottom of the viewport.
      { rootMargin: "0px 0px -80px 0px" }
    )
    observer.observe(sentinel)
    container.addEventListener("timeupdate", onVideo, true)
    container.addEventListener("ended", onVideo, true)
    return () => {
      observer.disconnect()
      container.removeEventListener("timeupdate", onVideo, true)
      container.removeEventListener("ended", onVideo, true)
    }
  }, [videos])

  return (
    <div ref={box}>
      <RichTextEditor
        initialContent={initial}
        editable={false}
        onChange={() => {
          /* read-only */
        }}
        pageMentions={hasKnow ? { openInNewTab: true } : false}
        lessonVideo={READ_ONLY_LESSON_VIDEO}
      />
      <div ref={end} aria-hidden className="h-px" />
    </div>
  )
}
