"use client"

import { useState, type FormEvent } from "react"
import { useEditorState, type Editor } from "@tiptap/react"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { checkEmbedInput, embedAttrs } from "@/lib/rich-text/embeds"
import { embedUiKey } from "@/lib/rich-text/extensions/embed-ui"

/** The URL dialog of embeds: opened by `/embed` to insert one, or by an embed's Edit to change its URL. */
export function EmbedUrlDialog({ editor }: { editor: Editor }) {
  const dialog = useEditorState({
    editor,
    selector: ({ editor }) => embedUiKey.getState(editor.state)?.dialog ?? null,
  })
  const open = dialog !== null
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) editor.chain().closeEmbedDialog().focus().run()
      }}
    >
      {open ? (
        <EmbedUrlForm
          key={dialog.pos ?? "new"}
          editor={editor}
          pos={dialog.pos}
        />
      ) : null}
    </Dialog>
  )
}

function EmbedUrlForm({ editor, pos }: { editor: Editor; pos: number | null }) {
  const t = useTranslations("editor.embed")
  const current = pos === null ? null : editor.state.doc.nodeAt(pos)
  const [value, setValue] = useState(
    typeof current?.attrs.url === "string" ? current.attrs.url : ""
  )
  const check = checkEmbedInput(value)
  // Checked as the person types; an empty field only disables Insert.
  const unsupported = "error" in check && check.error === "unsupported"

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!("embed" in check)) return
    if (pos === null || current?.type.name !== "embed") {
      editor
        .chain()
        .closeEmbedDialog()
        .focus()
        .insertContent({ type: "embed", attrs: embedAttrs(check.embed) })
        .run()
    } else {
      editor
        .chain()
        .closeEmbedDialog()
        .command(({ tr }) => {
          tr.setNodeMarkup(
            pos,
            undefined,
            embedAttrs(check.embed, current.attrs)
          )
          return true
        })
        .focus()
        .run()
    }
  }

  return (
    <DialogContent className="sm:max-w-md">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <DialogHeader>
          <DialogTitle>
            {pos === null ? t("insertTitle") : t("editTitle")}
          </DialogTitle>
          <DialogDescription>{t("providers")}</DialogDescription>
        </DialogHeader>
        <Field data-invalid={unsupported || undefined}>
          <FieldLabel htmlFor="embed-url">{t("urlLabel")}</FieldLabel>
          <Input
            id="embed-url"
            type="url"
            inputMode="url"
            autoFocus
            autoComplete="off"
            value={value}
            placeholder={t("urlPlaceholder")}
            aria-invalid={unsupported || undefined}
            aria-describedby={unsupported ? "embed-url-error" : undefined}
            onChange={(e) => setValue(e.target.value)}
          />
          {unsupported ? (
            <FieldError id="embed-url-error">
              {t("unsupportedError")}
            </FieldError>
          ) : null}
        </Field>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => editor.chain().closeEmbedDialog().focus().run()}
          >
            {t("cancel")}
          </Button>
          <Button type="submit" disabled={!("embed" in check)}>
            {pos === null ? t("insert") : t("save")}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
