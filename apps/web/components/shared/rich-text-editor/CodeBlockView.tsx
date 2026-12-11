"use client"

import { useEffect, useRef, useState } from "react"
import {
  NodeViewContent,
  NodeViewWrapper,
  type NodeViewProps,
} from "@tiptap/react"
import { CheckIcon, CopyIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

const PLAIN_LANGUAGE = "__plain__"

const CODE_LANGUAGES: readonly { value: string; label: string }[] = [
  { value: "", label: "plain" },
  { value: "typescript", label: "TypeScript" },
  { value: "javascript", label: "JavaScript" },
  { value: "python", label: "Python" },
  { value: "sql", label: "SQL" },
  { value: "bash", label: "Bash" },
  { value: "json", label: "JSON" },
  { value: "yaml", label: "YAML" },
  { value: "xml", label: "HTML / XML" },
  { value: "css", label: "CSS" },
  { value: "markdown", label: "Markdown" },
  { value: "java", label: "Java" },
  { value: "csharp", label: "C#" },
  { value: "go", label: "Go" },
  { value: "rust", label: "Rust" },
  { value: "php", label: "PHP" },
  { value: "ruby", label: "Ruby" },
  { value: "c", label: "C" },
  { value: "cpp", label: "C++" },
  { value: "diff", label: "Diff" },
]

function languageLabel(
  value: string | null | undefined,
  plainLabel: string
): string {
  if (!value) return plainLabel
  const match = CODE_LANGUAGES.find((lang) => lang.value === value)
  return match ? match.label : value
}

export function CodeBlockView({
  node,
  editor,
  updateAttributes,
}: NodeViewProps) {
  const t = useTranslations("editor")
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const editable = editor.isEditable
  const language =
    typeof node.attrs.language === "string" ? node.attrs.language : ""

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    },
    []
  )

  const handleCopy = () => {
    const text = node.textContent
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true)
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => setCopied(false), 1800)
    })
  }

  const plainLabel = t("codeBlock.plainText")
  const hasOption = CODE_LANGUAGES.some((lang) => lang.value === language)

  return (
    <NodeViewWrapper className="not-prose my-3 overflow-hidden rounded-lg border bg-muted/50">
      <div
        contentEditable={false}
        className="flex items-center justify-between gap-2 border-b bg-muted/80 px-3 py-1.5 text-xs text-muted-foreground select-none"
      >
        {editable ? (
          <Select
            value={language || PLAIN_LANGUAGE}
            onValueChange={(value) =>
              updateAttributes({
                language: value === PLAIN_LANGUAGE ? null : value,
              })
            }
          >
            <SelectTrigger
              size="sm"
              aria-label={t("codeBlock.language")}
              className="max-w-44 text-xs font-medium text-foreground"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CODE_LANGUAGES.map((lang) => (
                <SelectItem
                  key={lang.value || PLAIN_LANGUAGE}
                  value={lang.value || PLAIN_LANGUAGE}
                >
                  {lang.value === "" ? plainLabel : lang.label}
                </SelectItem>
              ))}
              {!hasOption && language ? (
                <SelectItem value={language}>{language}</SelectItem>
              ) : null}
            </SelectContent>
          </Select>
        ) : (
          <span className="font-mono text-2xs font-medium tracking-wide uppercase">
            {languageLabel(language, plainLabel)}
          </span>
        )}
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-label={copied ? t("codeBlock.copied") : t("codeBlock.copy")}
          onClick={handleCopy}
          className="h-6 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
        >
          {copied ? (
            <>
              <CheckIcon className="size-3.5 text-success-text" />
              <span>{t("codeBlock.copied")}</span>
            </>
          ) : (
            <>
              <CopyIcon className="size-3.5" />
              <span>{t("codeBlock.copy")}</span>
            </>
          )}
        </Button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-foreground">
        <NodeViewContent<"code"> as="code" className="block" />
      </pre>
    </NodeViewWrapper>
  )
}
