"use client"

import { useState } from "react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { getErrorMessage } from "@/lib/api"
import {
  growApi,
  type PathDetail,
  type UpdatePathPayload,
} from "@/lib/grow-api"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"

/** Title, description and the path switches; every field saves on its own. */
export function PathSettingsSheet({
  path,
  open,
  onOpenChange,
  onChange,
}: {
  path: PathDetail
  open: boolean
  onOpenChange: (open: boolean) => void
  /** After a saved change, so the page reloads the path. */
  onChange: () => void
}) {
  const t = useTranslations("grow.learningPaths")
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{t("settingsTitle")}</SheetTitle>
          <SheetDescription>{t("changesSaveAutomatically")}</SheetDescription>
        </SheetHeader>
        {/* Keyed by open so the fields start from the saved values each time. */}
        {open && <Fields key={path.id} path={path} onChange={onChange} />}
      </SheetContent>
    </Sheet>
  )
}

function Fields({
  path,
  onChange,
}: {
  path: PathDetail
  onChange: () => void
}) {
  const t = useTranslations("grow.learningPaths")
  const [title, setTitle] = useState(path.title)
  const [description, setDescription] = useState(path.description ?? "")
  const [sequential, setSequential] = useState(path.sequential)
  const [restricted, setRestricted] = useState(path.restricted)

  const save = async (data: UpdatePathPayload, undo?: () => void) => {
    try {
      await growApi.updatePath(path.id, data)
      onChange()
    } catch (err) {
      undo?.()
      toast.error(getErrorMessage(err))
    }
  }

  return (
    <FieldGroup className="px-4 pb-6">
      <Field>
        <FieldLabel htmlFor="path-settings-title">{t("pathTitle")}</FieldLabel>
        <Input
          id="path-settings-title"
          value={title}
          maxLength={200}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => {
            const next = title.trim()
            if (!next) return setTitle(path.title)
            if (next !== path.title) void save({ title: next })
          }}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="path-settings-description">
          {t("description")}
        </FieldLabel>
        <Textarea
          id="path-settings-description"
          rows={4}
          maxLength={2000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={() => {
            const next = description.trim()
            if (next !== (path.description ?? ""))
              void save({ description: next === "" ? null : next })
          }}
        />
      </Field>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="path-sequential">{t("sequential")}</FieldLabel>
          <FieldDescription>{t("sequentialDescription")}</FieldDescription>
        </FieldContent>
        <Switch
          id="path-sequential"
          checked={sequential}
          onCheckedChange={(next) => {
            setSequential(next)
            void save({ sequential: next }, () => setSequential(!next))
          }}
        />
      </Field>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="path-restricted">{t("restricted")}</FieldLabel>
          <FieldDescription>{t("restrictedDescription")}</FieldDescription>
        </FieldContent>
        <Switch
          id="path-restricted"
          checked={restricted}
          onCheckedChange={(next) => {
            setRestricted(next)
            void save({ restricted: next }, () => setRestricted(!next))
          }}
        />
      </Field>
    </FieldGroup>
  )
}
