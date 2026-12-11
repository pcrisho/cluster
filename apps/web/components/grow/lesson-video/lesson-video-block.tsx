"use client"

import { NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react"
import type { NodeViewProps } from "@tiptap/react"
import { Trash2Icon, VideoIcon } from "lucide-react"
import { useTranslations } from "next-intl"
import { VideoNode } from "@cluster/editor-schema"

import { formatFileSize } from "@/lib/documents/utils"
import { getImageUrl } from "@/lib/images"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"

/**
 * An uploaded video between a lesson's paragraphs, played from `/files` with byte ranges. The
 * player measures it by `data-video-key` (D3: 90 % of each video).
 */
function LessonVideoView({
  node,
  editor,
  selected,
  deleteNode,
}: NodeViewProps) {
  const t = useTranslations("grow.inlineVideo")
  const { key, name, size } = node.attrs as {
    key: string
    name: string
    size: number
  }
  const editable = editor.isEditable
  return (
    <NodeViewWrapper
      as="figure"
      contentEditable={false}
      data-type="video"
      className="not-prose my-4 flex flex-col gap-2"
    >
      <video
        src={getImageUrl(key) ?? undefined}
        controls
        preload="metadata"
        playsInline
        aria-label={name}
        data-video-key={key}
        className={cn(
          "aspect-video w-full rounded-lg border bg-black",
          selected && editable && "ring-2 ring-primary ring-offset-2"
        )}
      />
      {editable && (
        <figcaption className="flex items-center gap-2 text-xs text-muted-foreground">
          <VideoIcon className="size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 truncate">{name}</span>
          <span className="shrink-0">· {formatFileSize(size)}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="ml-auto"
            aria-label={t("remove")}
            title={t("remove")}
            onClick={() => deleteNode()}
          >
            <Trash2Icon />
          </Button>
        </figcaption>
      )}
    </NodeViewWrapper>
  )
}

/** View layer of the shared `video` node, handed to the editor by GROW's lessons. */
export const LessonVideoBlock = VideoNode.extend({
  addNodeView() {
    return ReactNodeViewRenderer(LessonVideoView)
  },
})

/** For read-only lesson text: the block plays, nothing uploads. */
export const READ_ONLY_LESSON_VIDEO = { node: LessonVideoBlock }
