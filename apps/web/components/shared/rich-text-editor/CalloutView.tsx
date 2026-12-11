"use client"

import { useState, type ComponentType } from "react"
import {
  NodeViewContent,
  NodeViewWrapper,
  type NodeViewProps,
} from "@tiptap/react"
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  InfoIcon,
  MessageSquareIcon,
  OctagonAlertIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"
import {
  EDITOR_TONES,
  isEditorTone,
  type EditorTone,
} from "@cluster/editor-schema"

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { cn } from "@/lib/utils"

const TONE_ICONS: Record<EditorTone, ComponentType<{ className?: string }>> = {
  neutral: MessageSquareIcon,
  info: InfoIcon,
  success: CheckCircle2Icon,
  warning: AlertTriangleIcon,
  danger: OctagonAlertIcon,
}

const TONE_ICON_CLASS: Record<EditorTone, string> = {
  neutral: "text-neutral-text",
  info: "text-info-text",
  success: "text-success-text",
  warning: "text-warning-text",
  danger: "text-danger-text",
}

const TONE_SWATCH_CLASS: Record<EditorTone, string> = {
  neutral: "bg-neutral-subtle border-neutral-border text-neutral-text",
  info: "bg-info-subtle border-info-border text-info-text",
  success: "bg-success-subtle border-success-border text-success-text",
  warning: "bg-warning-subtle border-warning-border text-warning-text",
  danger: "bg-danger-subtle border-danger-border text-danger-text",
}

export function CalloutView({ node, editor, updateAttributes }: NodeViewProps) {
  const t = useTranslations("editor")
  const [open, setOpen] = useState(false)
  const tone: EditorTone = isEditorTone(node.attrs.tone)
    ? node.attrs.tone
    : "info"
  const Icon = TONE_ICONS[tone]
  const editable = editor.isEditable

  return (
    <NodeViewWrapper
      data-type="callout"
      data-tone={tone}
      className="my-3 flex items-start gap-3 rounded-lg border px-3.5 py-2.5"
    >
      <div contentEditable={false} className="mt-0.5 shrink-0 select-none">
        {editable ? (
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={t("callout.changeTone")}
                title={t("callout.changeTone")}
                className={cn(
                  "flex size-6 items-center justify-center rounded-md transition-colors hover:bg-background/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  TONE_ICON_CLASS[tone]
                )}
              >
                <Icon className="size-4" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-fit p-1.5">
              <div className="flex items-center gap-1">
                {EDITOR_TONES.map((candidate) => {
                  const CandidateIcon = TONE_ICONS[candidate]
                  const label = t(`tones.${candidate}`)
                  const active = candidate === tone
                  return (
                    <button
                      key={candidate}
                      type="button"
                      aria-label={label}
                      aria-pressed={active}
                      title={label}
                      onClick={() => {
                        updateAttributes({ tone: candidate })
                        setOpen(false)
                      }}
                      className={cn(
                        "flex size-7 items-center justify-center rounded-md border transition-colors",
                        TONE_SWATCH_CLASS[candidate],
                        active && "ring-2 ring-primary ring-offset-1"
                      )}
                    >
                      <CandidateIcon className="size-3.5" />
                    </button>
                  )
                })}
              </div>
            </PopoverContent>
          </Popover>
        ) : (
          <span
            aria-hidden="true"
            className={cn(
              "flex size-6 items-center justify-center",
              TONE_ICON_CLASS[tone]
            )}
          >
            <Icon className="size-4" />
          </span>
        )}
      </div>
      <NodeViewContent className="min-w-0 flex-1 [&>p:first-child]:mt-0 [&>p:last-child]:mb-0" />
    </NodeViewWrapper>
  )
}
