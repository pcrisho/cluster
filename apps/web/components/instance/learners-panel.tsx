"use client"

import { useState } from "react"
import {
  BanIcon,
  CircleCheckIcon,
  GraduationCapIcon,
  SearchIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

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
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { StatusBadge } from "@/components/ui/status-badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { TablePagination } from "@/components/shared/table-pagination"
import { useSearchPage } from "@/hooks/use-search-page"
import { adminApi, type InstanceLearner } from "@/lib/admin-api"
import { getErrorMessage } from "@/lib/api"
import { useDates } from "@/lib/i18n/use-dates"

/** Learner accounts of the whole instance, for the superadmin: search, block and unblock. */
export function LearnersPanel() {
  const t = useTranslations("instance.learners")
  const tc = useTranslations("common")
  const dates = useDates()
  const list = useSearchPage(adminApi.listInstanceLearners)
  const [pending, setPending] = useState<InstanceLearner | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const learners = list.result?.items ?? []
  const nameOf = (l: InstanceLearner) => `${l.firstName} ${l.lastName}`

  async function setBlocked(learner: InstanceLearner) {
    const blocked = !learner.blockedAt
    setBusyId(learner.id)
    try {
      const updated = await adminApi.setLearnerBlocked(learner.id, blocked)
      list.setResult(
        (page) =>
          page && {
            ...page,
            items: page.items.map((l) => (l.id === updated.id ? updated : l)),
          }
      )
      toast.success(blocked ? t("blockedToast") : t("unblockedToast"))
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <InputGroup className="w-full sm:w-72">
        <InputGroupAddon>
          <SearchIcon />
        </InputGroupAddon>
        <InputGroupInput
          value={list.query}
          onChange={(e) => list.setQuery(e.target.value)}
          maxLength={100}
          placeholder={t("search")}
          aria-label={t("search")}
        />
      </InputGroup>

      <div className="flex flex-col gap-4" aria-busy={list.loading}>
        {list.loading && !list.result ? (
          <Skeleton className="h-72 w-full rounded-xl" />
        ) : list.error ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <TriangleAlertIcon />
              </EmptyMedia>
              <EmptyTitle>{t("loadFailed")}</EmptyTitle>
              <EmptyDescription>{list.error}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={list.reload}>
                {t("tryAgain")}
              </Button>
            </EmptyContent>
          </Empty>
        ) : learners.length === 0 ? (
          <Empty className="py-12">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                {list.q ? <SearchIcon /> : <GraduationCapIcon />}
              </EmptyMedia>
              <EmptyTitle>
                {list.q ? t("noMatchTitle") : t("emptyTitle")}
              </EmptyTitle>
              <EmptyDescription>
                {list.q ? t("noMatchBody") : t("emptyBody")}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border">
              <Table>
                <TableHeader className="bg-muted/50">
                  <TableRow>
                    <TableHead>{t("name")}</TableHead>
                    <TableHead>{t("organizations")}</TableHead>
                    <TableHead className="hidden 2xl:table-cell">
                      {t("created")}
                    </TableHead>
                    <TableHead>{t("lastSignIn")}</TableHead>
                    <TableHead>{t("status")}</TableHead>
                    <TableHead className="text-right">
                      <span className="sr-only">{t("actions")}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {learners.map((learner) => (
                    <TableRow key={learner.id}>
                      <TableCell className="py-3">
                        <div className="font-medium">{nameOf(learner)}</div>
                        <div className="text-xs text-muted-foreground">
                          {learner.email}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {learner.organizations.length === 0 ? (
                          <span className="text-muted-foreground">
                            {t("none")}
                          </span>
                        ) : (
                          learner.organizations.map((org, i) => (
                            <span
                              key={org.id}
                              className={
                                org.active ? undefined : "text-muted-foreground"
                              }
                            >
                              {i > 0 && ", "}
                              {org.active
                                ? org.name
                                : t("removedFrom", { name: org.name })}
                            </span>
                          ))
                        )}
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap tabular-nums 2xl:table-cell">
                        {dates.instant(learner.createdAt)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">
                        {learner.lastSignInAt
                          ? dates.instant(learner.lastSignInAt)
                          : t("never")}
                      </TableCell>
                      <TableCell>
                        {learner.blockedAt ? (
                          <StatusBadge tone="danger" icon={BanIcon}>
                            {t("blocked")}
                          </StatusBadge>
                        ) : (
                          <StatusBadge tone="success" icon={CircleCheckIcon}>
                            {t("active")}
                          </StatusBadge>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === learner.id}
                          onClick={() => setPending(learner)}
                        >
                          {busyId === learner.id && (
                            <Spinner data-icon="inline-start" />
                          )}
                          {learner.blockedAt ? t("unblock") : t("block")}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {list.result && (
              <TablePagination
                page={list.result.page}
                pageSize={list.result.pageSize}
                total={list.result.total}
                onPageChange={list.setPage}
              />
            )}
          </>
        )}
      </div>

      <AlertDialog
        open={!!pending}
        onOpenChange={(open) => !open && setPending(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending?.blockedAt
                ? t("unblockTitle", { name: pending ? nameOf(pending) : "" })
                : t("blockTitle", { name: pending ? nameOf(pending) : "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.blockedAt ? t("unblockBody") : t("blockBody")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant={pending?.blockedAt ? "default" : "destructive"}
              onClick={() => {
                if (pending) void setBlocked(pending)
                setPending(null)
              }}
            >
              {pending?.blockedAt ? t("unblock") : t("block")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
