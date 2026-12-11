"use client"

import { useCallback, useEffect, useState } from "react"
import { GlobeIcon, LockIcon, PlusIcon, XIcon } from "lucide-react"
import { toast } from "sonner"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import {
  PRINCIPAL_ICON,
  PrincipalPicker,
} from "@/components/shared/principal-picker"
import { getErrorMessage } from "@/lib/api"
import {
  knowApi,
  type PageAccessRole,
  type PageAccessSummary,
} from "@/lib/know-api"
import type { Principal } from "@/lib/org-api"
import { pageTitle } from "@/lib/page-title"

const PAGE_ROLES: PageAccessRole[] = ["VIEWER", "EDITOR"]

interface SharePageDialogProps {
  pageId: string
  pageName: string
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Called after any change so the page and tree reflect the new restriction state. */
  onChanged: () => void
}

export function SharePageDialog({
  pageId,
  pageName,
  open,
  onOpenChange,
  onChanged,
}: SharePageDialogProps) {
  const tr = useTranslations("know.roles")
  const ts = useTranslations("know.share")
  const t = useTranslations("know.pageShare")
  const [summary, setSummary] = useState<PageAccessSummary | null>(null)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const data = await knowApi.getPageAccess(pageId)
      setSummary(data)
    } catch (err) {
      toast.error(getErrorMessage(err))
    }
  }, [pageId])

  useEffect(() => {
    if (open) {
      queueMicrotask(() => {
        setAdding(false)
        void load()
      })
    }
  }, [open, load])

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    try {
      await action()
      await load()
      onChanged()
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const entries = summary?.entries ?? []
  const taken = new Set(
    entries.map((e) => `${e.principal.type}:${e.principal.id}`)
  )
  const inheritedNames = (summary?.inheritedFrom ?? [])
    .map((a) => pageTitle(a.title))
    .join(" / ")

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("title", { name: pageTitle(pageName) })}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        {summary === null ? (
          <div className="space-y-3">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (
          <div className="min-w-0 space-y-5">
            {summary.inheritedFrom.length > 0 && (
              <div className="flex items-start gap-2.5 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
                <LockIcon className="mt-0.5 size-3.5 shrink-0" />
                <p>
                  {summary.restricted
                    ? t("inheritedAlsoRestricted", { names: inheritedNames })
                    : t("inheritedBanner", { names: inheritedNames })}
                </p>
              </div>
            )}

            <section className="flex items-start gap-3 rounded-lg border p-3">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
                {summary.restricted ? (
                  <LockIcon className="size-4" />
                ) : (
                  <GlobeIcon className="size-4" />
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Select
                  value={summary.restricted ? "restricted" : "inherit"}
                  disabled={busy}
                  onValueChange={(value) =>
                    void run(() =>
                      knowApi.setPageRestricted(pageId, value === "restricted")
                    )
                  }
                >
                  <SelectTrigger
                    className="w-full"
                    aria-label={t("pageAccess")}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="inherit">{t("inherit")}</SelectItem>
                    <SelectItem value="restricted">
                      {t("restricted")}
                    </SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  {summary.restricted
                    ? t("restrictedHint")
                    : summary.inheritedFrom.length > 0
                      ? t("inheritParentHint")
                      : summary.spaceRestricted
                        ? t("inheritRestrictedSpaceHint")
                        : t("inheritOpenSpaceHint")}
                </p>
              </div>
            </section>

            {summary.restricted ? (
              <>
                <section className="space-y-2">
                  <h3 className="text-sm font-medium">{ts("people")}</h3>
                  {entries.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      {t("nobody")}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {PAGE_ROLES.map(
                      (role) => `${tr(role)}: ${tr(`${role}_hint`)}`
                    ).join(" · ")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("narrowingNote")}
                  </p>
                  {summary.hiddenCount > 0 && (
                    <p className="text-xs text-muted-foreground">
                      {ts("hiddenEntries", { count: summary.hiddenCount })}
                    </p>
                  )}
                  <ul className="space-y-1">
                    {entries.map((entry) => {
                      const Icon = PRINCIPAL_ICON[entry.principal.type]
                      return (
                        <li
                          key={entry.id}
                          className="flex items-center gap-3 rounded-md px-1 py-1.5"
                        >
                          <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
                            <Icon className="size-4 text-muted-foreground" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium">
                              {entry.principal.name}
                            </div>
                            <div className="truncate text-xs text-muted-foreground">
                              {entry.principal.type === "USER"
                                ? entry.principal.detail
                                : entry.principal.type === "ORG_NODE"
                                  ? entry.principal.main
                                    ? ts("mainNode")
                                    : ts("area")
                                  : ts("position")}
                            </div>
                          </div>
                          <Select
                            value={entry.role}
                            disabled={busy}
                            onValueChange={(role) =>
                              void run(() =>
                                knowApi.setPageAccessRole(
                                  pageId,
                                  entry.id,
                                  role as PageAccessRole
                                )
                              )
                            }
                          >
                            <SelectTrigger
                              size="sm"
                              className="w-28"
                              aria-label={ts("roleOf", {
                                name: entry.principal.name,
                              })}
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {PAGE_ROLES.map((role) => (
                                <SelectItem key={role} value={role}>
                                  {tr(role)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8"
                            disabled={busy}
                            aria-label={ts("remove", {
                              name: entry.principal.name,
                            })}
                            onClick={() =>
                              void run(() =>
                                knowApi.removePageAccess(pageId, entry.id)
                              )
                            }
                          >
                            <XIcon className="size-4" />
                          </Button>
                        </li>
                      )
                    })}
                  </ul>
                </section>

                <section>
                  {adding ? (
                    <PrincipalPicker
                      taken={taken}
                      onPick={(p: Principal) => {
                        setAdding(false)
                        void run(() =>
                          knowApi.addPageAccess(pageId, {
                            principalType: p.type,
                            principalId: p.id,
                            role: "VIEWER",
                          })
                        )
                      }}
                    />
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => setAdding(true)}
                    >
                      <PlusIcon data-icon="inline-start" />
                      {ts("add")}
                    </Button>
                  )}
                </section>
              </>
            ) : (
              entries.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {t("savedEntriesInactive", { count: entries.length })}
                </p>
              )
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
