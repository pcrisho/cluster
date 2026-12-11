"use client"

import { useState } from "react"
import Link from "next/link"
import {
  ChartColumnIcon,
  CircleCheckIcon,
  CircleMinusIcon,
  GlobeIcon,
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
import { adminApi, type OrgExternal } from "@/lib/admin-api"
import { getErrorMessage } from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { useDates } from "@/lib/i18n/use-dates"

// Externals show in the compliance report only with every course (scope=all).
const REPORT_HREF = "/grow/reports?scope=all&audience=externals"

/** The organization's external learners, for its ADMIN: search and remove. Their progress is in the GROW report. */
export function ExternalsPanel() {
  const t = useTranslations("settings.externals")
  const tc = useTranslations("common")
  const dates = useDates()
  const { user } = useAuth()
  const list = useSearchPage(adminApi.listExternals)
  const [pending, setPending] = useState<OrgExternal | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const externals = list.result?.items ?? []

  async function remove(external: OrgExternal) {
    setBusyId(external.id)
    try {
      await adminApi.removeExternal(external.id)
      toast.success(t("removedToast"))
      list.reload()
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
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
        {user?.modules.includes("GROW") && (
          <Button asChild variant="outline" className="sm:ml-auto">
            <Link href={REPORT_HREF}>
              <ChartColumnIcon data-icon="inline-start" />
              {t("report")}
            </Link>
          </Button>
        )}
      </div>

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
        ) : externals.length === 0 ? (
          <Empty className="py-12">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                {list.q ? <SearchIcon /> : <GlobeIcon />}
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
                    <TableHead>{t("joined")}</TableHead>
                    <TableHead>{t("status")}</TableHead>
                    <TableHead className="text-right">
                      <span className="sr-only">{t("actions")}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {externals.map((external) => (
                    <TableRow key={external.id}>
                      <TableCell className="py-3">
                        <div className="font-medium">{external.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {external.email}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">
                        {dates.instant(external.createdAt)}
                      </TableCell>
                      <TableCell>
                        {external.active ? (
                          <StatusBadge tone="success" icon={CircleCheckIcon}>
                            {t("active")}
                          </StatusBadge>
                        ) : (
                          <StatusBadge tone="neutral" icon={CircleMinusIcon}>
                            {t("removed")}
                          </StatusBadge>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {external.active && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === external.id}
                            onClick={() => setPending(external)}
                          >
                            {busyId === external.id && (
                              <Spinner data-icon="inline-start" />
                            )}
                            {t("remove")}
                          </Button>
                        )}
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
              {t("removeTitle", { name: pending?.name ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>{t("removeBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (pending) void remove(pending)
                setPending(null)
              }}
            >
              {t("remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
