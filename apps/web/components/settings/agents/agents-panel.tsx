"use client"

import { useCallback, useEffect, useState } from "react"
import { BotOffIcon } from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { FieldGroup } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import {
  agentsApi,
  type AgentConnection,
  type AgentOptions,
} from "@/lib/agents-api"
import { getErrorMessage, type AuthUser } from "@/lib/api"
import { AgentConnectionList } from "./agent-connection-list"
import { CopyField } from "./copy-field"
import { CreateTokenDialog } from "./create-token-dialog"

/** The agents a person connected and how to connect one; an ADMIN also sees everyone else's. */
export function AgentsPanel({ user }: { user: AuthUser }) {
  const t = useTranslations("settings.agents")
  const isAdmin = user.role === "ADMIN"
  const [options, setOptions] = useState<AgentOptions | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  const [own, setOwn] = useState<AgentConnection[] | null>(null)
  const [others, setOthers] = useState<AgentConnection[] | null>(null)
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    try {
      const [mine, all] = await Promise.all([
        agentsApi.listOwn(),
        isAdmin ? agentsApi.listOrganization() : [],
      ])
      setOwn(mine)
      setOthers(all.filter((c) => c.user?.id !== user.id))
    } catch (err) {
      toast.error(getErrorMessage(err))
    }
  }, [isAdmin, user.id])

  useEffect(() => {
    queueMicrotask(() => void load())
    agentsApi
      .options()
      .then(setOptions)
      .catch((err) => setRefused(getErrorMessage(err)))
  }, [load])

  return (
    <div className="flex flex-col gap-6">
      {refused ? (
        <Empty className="py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <BotOffIcon />
            </EmptyMedia>
            <EmptyTitle>{t("connectTitle")}</EmptyTitle>
            <EmptyDescription>{refused}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{t("connectTitle")}</CardTitle>
            <CardDescription>{t("connectBody")}</CardDescription>
          </CardHeader>
          <CardContent>
            {!options ? (
              <Skeleton className="h-40 w-full" />
            ) : (
              <FieldGroup className="max-w-2xl">
                <CopyField
                  id="mcp-url"
                  label={t("address")}
                  value={options.mcpUrl}
                  hint={t("addressHint")}
                />
                <CopyField
                  id="mcp-claude-code"
                  label={t("claudeCode")}
                  value={`claude mcp add --transport http cluster ${options.mcpUrl}`}
                />
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="text-sm">
                    <p className="font-medium">{t("tokenTitle")}</p>
                    <p className="text-muted-foreground">{t("tokenBody")}</p>
                  </div>
                  <Button
                    variant="outline"
                    className="self-start sm:self-auto"
                    onClick={() => setCreating(true)}
                  >
                    {t("createToken")}
                  </Button>
                </div>
              </FieldGroup>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("ownTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <AgentConnectionList
            connections={own}
            empty={t("ownEmpty")}
            onChanged={load}
          />
        </CardContent>
      </Card>

      {isAdmin && (
        <Card>
          <CardHeader>
            <CardTitle>{t("orgTitle")}</CardTitle>
            <CardDescription>{t("orgBody")}</CardDescription>
          </CardHeader>
          <CardContent>
            <AgentConnectionList
              connections={others}
              empty={t("orgEmpty")}
              onChanged={load}
            />
          </CardContent>
        </Card>
      )}

      {creating && options && (
        <CreateTokenDialog
          options={options}
          onCreated={load}
          onClose={() => setCreating(false)}
        />
      )}
    </div>
  )
}
