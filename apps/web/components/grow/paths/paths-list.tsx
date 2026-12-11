"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { LockIcon, PlusIcon, RouteIcon, TriangleAlertIcon } from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { getErrorMessage } from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { useBreadcrumb } from "@/lib/breadcrumb-context"
import { growApi, isCourseManager, type LearningPath } from "@/lib/grow-api"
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
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Spinner } from "@/components/ui/spinner"
import { StatusBadge } from "@/components/ui/status-badge"
import { Textarea } from "@/components/ui/textarea"
import { CourseStatusBadge } from "@/components/grow/course-status-badge"
import { CourseCardSkeleton } from "@/components/grow/learn/course-card"
import { LearnerStatusBadge } from "@/components/grow/learn/learner-status-badge"

/** Learning paths the person can follow, required ones first; course managers also create and see drafts. */
export function PathsList() {
  const t = useTranslations("grow.learningPaths")
  const { user } = useAuth()
  const manager = isCourseManager(user)
  const { setItems: setBreadcrumb } = useBreadcrumb()
  const [paths, setPaths] = useState<LearningPath[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    setBreadcrumb([{ label: "GROW", href: "/grow" }, { label: t("title") }])
  }, [setBreadcrumb, t])

  const load = useCallback(async () => {
    try {
      const list = await growApi.listPaths()
      // Required first, then by title (the API sorts by title).
      setPaths(
        [...list].sort((a, b) => Number(b.mandatory) - Number(a.mandatory))
      )
      setError(null)
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }, [])

  useEffect(() => {
    Promise.resolve().then(load)
  }, [load])

  return (
    <div className="flex flex-col gap-4">
      {manager && (
        <div className="flex justify-end">
          <Button onClick={() => setCreating(true)}>
            <PlusIcon data-icon="inline-start" />
            {t("newPath")}
          </Button>
          <NewPathDialog open={creating} onOpenChange={setCreating} />
        </div>
      )}
      {error ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <TriangleAlertIcon />
            </EmptyMedia>
            <EmptyTitle>{t("loadErrorTitle")}</EmptyTitle>
            <EmptyDescription>{error}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={() => void load()}>
              {t("tryAgain")}
            </Button>
          </EmptyContent>
        </Empty>
      ) : paths === null ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <CourseCardSkeleton key={i} />
          ))}
        </div>
      ) : paths.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <RouteIcon />
            </EmptyMedia>
            <EmptyTitle>{t("emptyTitle")}</EmptyTitle>
            <EmptyDescription>
              {manager ? t("emptyManager") : t("emptyLearner")}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {paths.map((path) => (
            <PathCard key={path.id} path={path} manager={manager} />
          ))}
        </div>
      )}
    </div>
  )
}

function PathCard({ path, manager }: { path: LearningPath; manager: boolean }) {
  const t = useTranslations("grow.learningPaths")
  const { done, total } = path.progress
  return (
    <Link
      href={`/grow/paths/${path.id}`}
      className="group flex h-full flex-col gap-3 rounded-xl border bg-card p-4 transition-colors outline-none hover:border-foreground/25 focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <RouteIcon className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 className="line-clamp-2 font-medium group-hover:underline">
            {path.title}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("courseCount", { count: total })}
          </p>
        </div>
      </div>
      {path.description && (
        <p className="line-clamp-2 text-sm text-muted-foreground">
          {path.description}
        </p>
      )}
      {total > 0 && path.status === "PUBLISHED" && (
        <Progress
          value={Math.round((done / total) * 100)}
          aria-label={t("progressAria", { done, total })}
        />
      )}
      <div className="mt-auto flex flex-wrap items-center gap-1.5">
        {manager && path.status !== "PUBLISHED" ? (
          <CourseStatusBadge status={path.status} />
        ) : (
          <LearnerStatusBadge state={path.state} dueAt={path.dueAt} />
        )}
        {path.mandatory && (
          <StatusBadge tone="neutral">{t("required")}</StatusBadge>
        )}
        {manager && path.restricted && (
          <StatusBadge tone="neutral" icon={LockIcon}>
            {t("restricted")}
          </StatusBadge>
        )}
      </div>
    </Link>
  )
}

function NewPathDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const t = useTranslations("grow.learningPaths")
  const router = useRouter()
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const [saving, setSaving] = useState(false)

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    setSaving(true)
    try {
      const path = await growApi.createPath({
        title: title.trim(),
        description: description.trim() || undefined,
      })
      router.push(`/grow/paths/${path.id}`)
    } catch (err) {
      toast.error(getErrorMessage(err))
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent>
        <form onSubmit={(e) => void create(e)} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t("newPath")}</DialogTitle>
            <DialogDescription>{t("newPathDescription")}</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="new-path-title">{t("pathTitle")}</FieldLabel>
              <Input
                id="new-path-title"
                value={title}
                maxLength={200}
                autoFocus
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-path-description">
                {t("description")}
              </FieldLabel>
              <Textarea
                id="new-path-description"
                rows={3}
                maxLength={2000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => onOpenChange(false)}
            >
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={saving || !title.trim()}>
              {saving && <Spinner data-icon="inline-start" />}
              {t("create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
