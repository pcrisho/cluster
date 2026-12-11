"use client"

import { useEffect, useState } from "react"
import { PlusIcon, XIcon } from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { getErrorMessage } from "@/lib/api"
import { growApi } from "@/lib/grow-api"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { ReportMultiFilter } from "@/components/grow/reports/report-multi-filter"
import {
  useCourseOptions,
  type CourseOption,
} from "@/components/grow/use-course-options"

/** Courses a learner completes before starting this one; saves on every change (a cycle is refused). */
export function PrerequisitesField({ courseId }: { courseId: string }) {
  const t = useTranslations("grow.prerequisites")
  const courses = useCourseOptions()
  const [selected, setSelected] = useState<CourseOption[] | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    growApi
      .getPrerequisites(courseId)
      .then(setSelected)
      .catch((err) => toast.error(getErrorMessage(err)))
  }, [courseId])

  const save = async (ids: string[]) => {
    setBusy(true)
    try {
      setSelected(await growApi.setPrerequisites(courseId, ids))
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const ids = selected?.map((c) => c.id) ?? []
  return (
    <Field>
      <FieldLabel>{t("label")}</FieldLabel>
      <FieldDescription>{t("description")}</FieldDescription>
      {selected === null ? (
        <Skeleton className="h-8 w-full" />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {selected.map((course) => (
            <Badge key={course.id} variant="secondary" className="gap-1 pr-1">
              <span className="max-w-48 truncate">{course.title}</span>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t("remove", { title: course.title })}
                disabled={busy}
                onClick={() => void save(ids.filter((id) => id !== course.id))}
              >
                <XIcon />
              </Button>
            </Badge>
          ))}
          <ReportMultiFilter
            label={t("label")}
            options={(courses ?? [])
              .filter((c) => c.id !== courseId && c.status !== "ARCHIVED")
              .map((c) => ({ value: c.id, label: c.title }))}
            selected={ids}
            onChange={(next) => void save(next)}
            trigger={
              <Button variant="outline" size="sm" disabled={busy || !courses}>
                <PlusIcon data-icon="inline-start" />
                {t("add")}
              </Button>
            }
          />
        </div>
      )}
    </Field>
  )
}
