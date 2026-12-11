"use client"

import { useCallback, useInsertionEffect, useRef, useState } from "react"
import { useTranslations } from "next-intl"

import { useAuth } from "@/lib/auth-context"
import { uploadBodyImage } from "@/lib/images"
import { parseRichText, serializeRichText } from "@/lib/rich-text/content"
import { RichTextEditor } from "@/components/shared/rich-text-editor/RichTextEditor"
import { inlineVideoUploader } from "@/components/grow/lesson-video/inline-video-upload"
import { LessonVideoBlock } from "@/components/grow/lesson-video/lesson-video-block"

interface LessonTextEditorProps {
  courseId: string
  initialDoc: unknown
  onChange: (doc: unknown) => void
}

/**
 * The text of a lesson, edited with the shared editor (not collaborative). Mount it keyed by the
 * step: the document is pinned on mount so saves never reset what the author is typing.
 */
export function LessonTextEditor({
  courseId,
  initialDoc,
  onChange,
}: LessonTextEditorProps) {
  const t = useTranslations("grow.lessonEditor")
  const { user } = useAuth()
  const hasKnow = user?.modules.includes("KNOW") ?? false
  const [initial] = useState(() => serializeRichText(initialDoc))
  const [lessonVideo] = useState(() => ({
    node: LessonVideoBlock,
    upload: inlineVideoUploader(courseId),
  }))
  const onChangeRef = useRef(onChange)
  useInsertionEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  const handleChange = useCallback(
    (raw: string) => onChangeRef.current(parseRichText(raw)),
    []
  )

  return (
    <RichTextEditor
      initialContent={initial}
      onChange={handleChange}
      onImageUpload={uploadBodyImage}
      lessonVideo={lessonVideo}
      pageMentions={
        hasKnow ? { publishedOnly: true, openInNewTab: true } : false
      }
      placeholder={t("placeholder")}
    />
  )
}
