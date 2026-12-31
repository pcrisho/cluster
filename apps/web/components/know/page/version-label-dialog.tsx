"use client"

import { useId, useState, type FormEvent } from "react"
import { useTranslations } from "next-intl"

import { getErrorMessage } from "@/lib/api"
import { suggestLabels, VERSION_LABEL_MAX } from "@/lib/version-label"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"

interface VersionLabelDialogProps {
  title: string
  description: string
  /** Names the page's versions already have; `null` while they load. */
  labels: (string | null)[] | null
  /** The name to change, when the version has one. */
  current?: string | null
  onClose: () => void
  /** Saves the name (`null` removes it); a rejection keeps the dialog open with the reason. */
  onSubmit: (label: string | null) => Promise<void>
}

/** Asks for the name of a page version, with the next small and big numbers one click away. Mount it to open it. */
export function VersionLabelDialog({
  title,
  description,
  labels,
  current = null,
  onClose,
  onSubmit,
}: VersionLabelDialogProps) {
  const tc = useTranslations("common")
  const t = useTranslations("know.versions")
  const id = useId()
  const [label, setLabel] = useState(current ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const suggested = labels && suggestLabels(labels)

  const submit = async (value: string | null) => {
    setBusy(true)
    setError(null)
    try {
      await onSubmit(value)
    } catch (err) {
      setError(getErrorMessage(err))
      setBusy(false)
    }
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (label.trim() && !busy) void submit(label.trim())
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <form onSubmit={handleSubmit} className="contents">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <Field data-invalid={error !== null}>
            <FieldLabel htmlFor={id}>{t("name")}</FieldLabel>
            <Input
              id={id}
              value={label}
              maxLength={VERSION_LABEL_MAX}
              autoComplete="off"
              aria-invalid={error !== null}
              onChange={(e) => {
                setLabel(e.target.value)
                setError(null)
              }}
            />
            {error ? (
              <FieldError>{error}</FieldError>
            ) : (
              <FieldDescription>{t("nameHint")}</FieldDescription>
            )}
            {suggested && (
              <div className="flex flex-wrap gap-2">
                {suggested.small && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setLabel(suggested.small!)}
                  >
                    {t("smallChange", { version: suggested.small })}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setLabel(suggested.big)}
                >
                  {suggested.small
                    ? t("bigChange", { version: suggested.big })
                    : suggested.big}
                </Button>
              </div>
            )}
          </Field>
          <DialogFooter>
            {current !== null && (
              <Button
                type="button"
                variant="ghost"
                className="sm:mr-auto"
                disabled={busy}
                onClick={() => void submit(null)}
              >
                {t("removeName")}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={onClose}
            >
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={busy || !label.trim()}>
              {busy && <Spinner data-icon="inline-start" />}
              {tc("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
