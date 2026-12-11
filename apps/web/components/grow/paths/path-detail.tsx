"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  ArchiveIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  LockIcon,
  PlusIcon,
  RouteIcon,
  SettingsIcon,
  Trash2Icon,
  UsersIcon,
  XIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { ApiError, getErrorMessage } from "@/lib/api"
import { useBreadcrumb } from "@/lib/breadcrumb-context"
import { growApi, type PathCourse, type PathDetail } from "@/lib/grow-api"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Progress } from "@/components/ui/progress"
import { Skeleton } from "@/components/ui/skeleton"
import { StatusBadge } from "@/components/ui/status-badge"
import { EntityGlyph } from "@/components/shared/entity-glyph"
import { AssignDialog } from "@/components/grow/assign-dialog"
import { CourseStatusBadge } from "@/components/grow/course-status-badge"
import { CourseLoadError } from "@/components/grow/learn/course-not-found"
import { LearnerStatusBadge } from "@/components/grow/learn/learner-status-badge"
import { PathSettingsSheet } from "@/components/grow/paths/path-settings-sheet"
import { ReportMultiFilter } from "@/components/grow/reports/report-multi-filter"
import { useCourseOptions } from "@/components/grow/use-course-options"

/** A learning path: the courses in order with the learner's progress; course managers edit, publish and assign it here. */
export function PathDetailView({ pathId }: { pathId: string }) {
  const t = useTranslations("grow.learningPaths")
  const { setItems: setBreadcrumb } = useBreadcrumb()
  const [path, setPath] = useState<PathDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notFound, setNotFound] = useState(false)

  const reload = useCallback(async () => {
    try {
      setPath(await growApi.getPath(pathId))
      setError(null)
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setNotFound(true)
      else setError(getErrorMessage(err))
    }
  }, [pathId])

  useEffect(() => {
    Promise.resolve().then(reload)
  }, [reload])

  useEffect(() => {
    setBreadcrumb([
      { label: "GROW", href: "/grow" },
      { label: t("title"), href: "/grow/paths" },
      { label: path?.title ?? t("path") },
    ])
  }, [setBreadcrumb, path?.title, t])

  if (notFound)
    return (
      <Empty className="py-20">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <RouteIcon />
          </EmptyMedia>
          <EmptyTitle>{t("notFoundTitle")}</EmptyTitle>
          <EmptyDescription>{t("notFoundDescription")}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild variant="outline">
            <Link href="/grow/paths">{t("backToPaths")}</Link>
          </Button>
        </EmptyContent>
      </Empty>
    )
  if (error) return <CourseLoadError error={error} onRetry={reload} />
  if (!path)
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-14 w-2/3" />
        <Skeleton className="h-40 w-full" />
      </div>
    )

  const { done, total } = path.progress
  const archived = path.status === "ARCHIVED"
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4">
        <div className="flex min-w-0 gap-4">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
            <RouteIcon className="size-6" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="text-xs font-medium text-muted-foreground uppercase">
              {t("path")}
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-balance">
              {path.title}
            </h1>
            {path.description && (
              <p className="text-sm text-pretty text-muted-foreground">
                {path.description}
              </p>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {path.canManage && <CourseStatusBadge status={path.status} />}
              {path.status === "PUBLISHED" && (
                <LearnerStatusBadge state={path.state} dueAt={path.dueAt} />
              )}
              {path.mandatory && (
                <StatusBadge tone="neutral">{t("required")}</StatusBadge>
              )}
              {path.sequential && (
                <StatusBadge tone="neutral" icon={LockIcon}>
                  {t("inOrder")}
                </StatusBadge>
              )}
            </div>
          </div>
        </div>
        {path.canManage && <ManagerBar path={path} onChange={setPath} />}
        {total > 0 && path.status === "PUBLISHED" && (
          <div className="flex flex-col gap-2 rounded-xl border bg-card p-4">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium">{t("yourProgress")}</span>
              <span className="text-muted-foreground tabular-nums">
                {t("progressSummary", { done, total })}
              </span>
            </div>
            <Progress
              value={Math.round((done / total) * 100)}
              aria-label={t("progressAria", { done, total })}
            />
          </div>
        )}
      </header>

      <section aria-labelledby="path-courses" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="path-courses" className="text-base font-semibold">
            {t("courses")}
          </h2>
          {path.canManage && !archived && (
            <AddCourses path={path} onChange={setPath} />
          )}
        </div>
        {path.courses.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noCourses")}</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {path.courses.map((course, index) => (
              <CourseRow
                key={course.id}
                path={path}
                course={course}
                index={index}
                onChange={setPath}
              />
            ))}
          </ol>
        )}
      </section>
    </div>
  )
}

function CourseRow({
  path,
  course,
  index,
  onChange,
}: {
  path: PathDetail
  course: PathCourse
  index: number
  onChange: (path: PathDetail) => void
}) {
  const t = useTranslations("grow.learningPaths")
  const [busy, setBusy] = useState(false)
  const ids = path.courses.map((c) => c.id)
  const editable = path.canManage && path.status !== "ARCHIVED"

  const save = async (next: string[]) => {
    setBusy(true)
    try {
      onChange(await growApi.setPathCourses(path.id, next))
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  const move = (to: number) => {
    const next = ids.filter((id) => id !== course.id)
    next.splice(to, 0, course.id)
    void save(next)
  }

  const locked = course.lockedBy.length > 0
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground tabular-nums">
        {index + 1}
      </span>
      <span className="hidden size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground sm:flex">
        <EntityGlyph
          iconType={course.iconType}
          icon={course.icon}
          emoji={course.emoji}
          fallback="graduation"
        />
      </span>
      <div className="flex min-w-0 flex-1 basis-40 flex-col gap-1">
        {course.available || path.canManage ? (
          <Link
            href={`/grow/courses/${course.id}`}
            className="line-clamp-2 font-medium hover:underline"
          >
            {course.title}
          </Link>
        ) : (
          <span className="line-clamp-2 font-medium text-muted-foreground">
            {course.title}
          </span>
        )}
        {locked && (
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <LockIcon className="size-3" aria-hidden />
            {t("completeFirst", {
              titles: course.lockedBy.map((c) => c.title).join(", "),
            })}
          </p>
        )}
        {!course.available && !path.canManage && (
          <p className="text-xs text-muted-foreground">{t("notAvailable")}</p>
        )}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {path.canManage && course.status !== "PUBLISHED" ? (
          <CourseStatusBadge status={course.status} />
        ) : (
          course.available && (
            <LearnerStatusBadge state={course.state} dueAt={null} />
          )
        )}
        {editable && (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("moveUp", { title: course.title })}
              disabled={busy || index === 0}
              onClick={() => move(index - 1)}
            >
              <ArrowUpIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("moveDown", { title: course.title })}
              disabled={busy || index === ids.length - 1}
              onClick={() => move(index + 1)}
            >
              <ArrowDownIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("removeCourse", { title: course.title })}
              disabled={busy}
              onClick={() => void save(ids.filter((id) => id !== course.id))}
            >
              <XIcon />
            </Button>
          </>
        )}
      </div>
    </li>
  )
}

function AddCourses({
  path,
  onChange,
}: {
  path: PathDetail
  onChange: (path: PathDetail) => void
}) {
  const t = useTranslations("grow.learningPaths")
  const courses = useCourseOptions()
  const ids = path.courses.map((c) => c.id)

  const save = async (next: string[]) => {
    try {
      // New picks go to the end, in the order they were picked.
      const added = next.filter((id) => !ids.includes(id))
      onChange(
        await growApi.setPathCourses(path.id, [
          ...ids.filter((id) => next.includes(id)),
          ...added,
        ])
      )
    } catch (err) {
      toast.error(getErrorMessage(err))
    }
  }

  return (
    <ReportMultiFilter
      label={t("addCourses")}
      options={(courses ?? [])
        .filter((c) => c.status !== "ARCHIVED" || ids.includes(c.id))
        .map((c) => ({ value: c.id, label: c.title }))}
      selected={ids}
      onChange={(next) => void save(next)}
      trigger={
        <Button variant="outline" size="sm" disabled={!courses}>
          <PlusIcon data-icon="inline-start" />
          {t("addCourses")}
        </Button>
      }
    />
  )
}

function ManagerBar({
  path,
  onChange,
}: {
  path: PathDetail
  onChange: (path: PathDetail) => void
}) {
  const t = useTranslations("grow.learningPaths")
  const router = useRouter()
  const [assigning, setAssigning] = useState(false)
  const [settings, setSettings] = useState(false)
  const [confirm, setConfirm] = useState<"archive" | "delete" | null>(null)
  const [busy, setBusy] = useState(false)

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await action()
      onChange(await growApi.getPath(path.id))
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    setBusy(true)
    try {
      await growApi.deletePath(path.id)
      router.push("/grow/paths")
    } catch (err) {
      toast.error(getErrorMessage(err))
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {path.status === "DRAFT" && (
        <Button
          disabled={busy}
          onClick={() => void run(() => growApi.publishPath(path.id))}
        >
          {t("publish")}
        </Button>
      )}
      {path.status === "ARCHIVED" && (
        <Button
          disabled={busy}
          onClick={() => void run(() => growApi.restorePath(path.id))}
        >
          {t("restore")}
        </Button>
      )}
      {path.status !== "ARCHIVED" && (
        <Button variant="outline" onClick={() => setAssigning(true)}>
          <UsersIcon data-icon="inline-start" />
          {t("assign")}
        </Button>
      )}
      <Button variant="outline" onClick={() => setSettings(true)}>
        <SettingsIcon data-icon="inline-start" />
        {t("settings")}
      </Button>
      {path.status === "PUBLISHED" && (
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => setConfirm("archive")}
        >
          <ArchiveIcon data-icon="inline-start" />
          {t("archive")}
        </Button>
      )}
      {!path.publishedAt && (
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => setConfirm("delete")}
        >
          <Trash2Icon data-icon="inline-start" />
          {t("delete")}
        </Button>
      )}

      <AssignDialog
        course={path}
        kind="path"
        open={assigning}
        onOpenChange={setAssigning}
      />
      <PathSettingsSheet
        path={path}
        open={settings}
        onOpenChange={setSettings}
        onChange={() => void run(async () => {})}
      />
      <AlertDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm === "delete" ? t("deleteTitle") : t("archiveTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === "delete"
                ? t("deleteDescription")
                : t("archiveDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant={confirm === "delete" ? "destructive" : "default"}
              onClick={() =>
                confirm === "delete"
                  ? void remove()
                  : void run(() => growApi.archivePath(path.id))
              }
            >
              {confirm === "delete" ? t("delete") : t("archive")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
