"use client"

import { useState } from "react"
import { BotIcon, EyeIcon, PencilIcon, TriangleAlertIcon } from "lucide-react"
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
import { Skeleton } from "@/components/ui/skeleton"
import { StatusBadge } from "@/components/ui/status-badge"
import { agentsApi, type AgentConnection } from "@/lib/agents-api"
import { getErrorMessage } from "@/lib/api"
import { useDates } from "@/lib/i18n/use-dates"

/** Connected agents, each with what it can do, when it was used and a way to disconnect it. */
export function AgentConnectionList({
  connections,
  empty,
  onChanged,
}: {
  /** `null` while loading. */
  connections: AgentConnection[] | null
  empty: string
  onChanged: () => void
}) {
  const t = useTranslations("settings.agents")
  const tc = useTranslations("common")
  const dates = useDates()
  const [pending, setPending] = useState<AgentConnection | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  async function revoke({ id }: AgentConnection) {
    setBusyId(id)
    try {
      await agentsApi.revoke(id)
      toast.success(t("disconnected"))
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setBusyId(null)
      onChanged()
    }
  }

  if (!connections) return <Skeleton className="h-16 w-full" />
  if (connections.length === 0)
    return <p className="text-sm text-muted-foreground">{empty}</p>

  return (
    <>
      <ul className="divide-y rounded-lg border">
        {connections.map((c) => {
          const expired = new Date(c.expiresAt) <= new Date()
          const facts = [
            c.user && `${c.user.firstName} ${c.user.lastName}`,
            c.allSpaces
              ? c.user
                ? t("allSpaces")
                : t("ownAllSpaces")
              : t("spaces", { count: c.spaceIds.length }),
            c.lastUsedAt
              ? t("used", { when: dates.relative(c.lastUsedAt) })
              : t("neverUsed"),
            !expired && t("expires", { date: dates.instant(c.expiresAt) }),
          ].filter(Boolean)
          return (
            <li
              key={c.id}
              className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center"
            >
              <BotIcon className="hidden size-5 shrink-0 text-muted-foreground sm:block" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  <span className="break-words">{c.name}</span>
                  {expired ? (
                    <StatusBadge tone="warning" icon={TriangleAlertIcon}>
                      {t("expired")}
                    </StatusBadge>
                  ) : (
                    <StatusBadge
                      tone={c.canWrite ? "info" : "neutral"}
                      icon={c.canWrite ? PencilIcon : EyeIcon}
                    >
                      {c.canWrite ? t("readWrite") : t("readOnly")}
                    </StatusBadge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {facts.join(" · ")}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="self-start sm:self-auto"
                disabled={busyId !== null}
                aria-label={t("disconnectFor", { name: c.name })}
                onClick={() => setPending(c)}
              >
                {t("disconnect")}
              </Button>
            </li>
          )
        })}
      </ul>

      <AlertDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("disconnectTitle", { name: pending?.name ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("disconnectBody")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => pending && void revoke(pending)}
            >
              {t("disconnect")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
