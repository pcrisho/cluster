"use client"

import { useState } from "react"
import { useTranslations } from "next-intl"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SettingSwitch } from "@/components/shared/setting-switch"
import type { InstanceSettings } from "@/lib/admin-api"

type PublicCourseSettings = Pick<
  InstanceSettings,
  "publicCoursesAllowed" | "learnerSignupOpen" | "externalCapPerOrg"
>

const MAX_CAP = 1_000_000

/** The instance's public-course switches (docs/specs/grow/public-courses); each saves on its own. */
export function PublicCoursesCard({
  settings,
  savingKey,
  onSave,
}: {
  settings: PublicCourseSettings
  savingKey: string | null
  onSave: (data: Partial<PublicCourseSettings>, key: string) => void
}) {
  const t = useTranslations("instance.publicCourses")
  const [cap, setCap] = useState(String(settings.externalCapPerOrg))

  const saveCap = () => {
    const value = Number(cap)
    if (cap.trim() === "" || !Number.isInteger(value) || value < 0)
      return setCap(String(settings.externalCapPerOrg))
    const next = Math.min(value, MAX_CAP)
    setCap(String(next))
    if (next !== settings.externalCapPerOrg)
      onSave({ externalCapPerOrg: next }, "externalCapPerOrg")
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <SettingSwitch
            id="public-courses-allowed"
            label={t("allowedLabel")}
            description={t("allowedHint")}
            checked={settings.publicCoursesAllowed}
            disabled={savingKey === "publicCoursesAllowed"}
            onChange={(publicCoursesAllowed) =>
              onSave({ publicCoursesAllowed }, "publicCoursesAllowed")
            }
          />
          <SettingSwitch
            id="learner-signup-open"
            label={t("signupLabel")}
            description={t("signupHint")}
            checked={settings.learnerSignupOpen}
            disabled={savingKey === "learnerSignupOpen"}
            onChange={(learnerSignupOpen) =>
              onSave({ learnerSignupOpen }, "learnerSignupOpen")
            }
          />
          <Field className="max-w-xs">
            <FieldLabel htmlFor="external-cap">{t("capLabel")}</FieldLabel>
            <Input
              id="external-cap"
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_CAP}
              step={1}
              value={cap}
              disabled={savingKey === "externalCapPerOrg"}
              onChange={(e) => setCap(e.target.value)}
              onBlur={saveCap}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur()
              }}
            />
            <FieldDescription>{t("capHint")}</FieldDescription>
          </Field>
        </FieldGroup>
      </CardContent>
    </Card>
  )
}
