"use client"

import { useEffect, useState } from "react"
import {
  BotIcon,
  CircleCheckIcon,
  ShieldXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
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
import { FieldError, FieldGroup } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { agentsApi, type AgentGrant, type OAuthReview } from "@/lib/agents-api"
import { getErrorMessage, type AuthUser } from "@/lib/api"
import { AgentGrantFields, isGrantComplete } from "./agent-grant-fields"

/**
 * An app asks to work as this person: who it says it is, where the answer goes, what it may do. The API
 * checked the request; one it does not trust is explained here and never sent back.
 */
export function OAuthConsent({
  user,
  query,
}: {
  user: AuthUser
  query: string
}) {
  const t = useTranslations("settings.agents.consent")
  const tc = useTranslations("common")
  const [review, setReview] = useState<OAuthReview | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  const [grant, setGrant] = useState<AgentGrant>({
    canWrite: false,
    spaceIds: null,
  })
  const [state, setState] = useState<"asking" | "sending" | "done">("asking")
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    agentsApi
      .reviewOAuth(query)
      .then((r) => {
        setReview(r)
        setGrant({ canWrite: r.wantsWrite && r.canWrite, spaceIds: null })
      })
      .catch((err) => setRefused(getErrorMessage(err)))
  }, [query])

  async function allow() {
    setState("sending")
    setError(null)
    try {
      const { redirectTo } = await agentsApi.approveOAuth(query, grant)
      setState("done")
      window.location.assign(redirectTo)
    } catch (err) {
      setError(getErrorMessage(err))
      setState("asking")
    }
  }

  if (refused)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ShieldXIcon />
          </EmptyMedia>
          <EmptyTitle>{t("refusedTitle")}</EmptyTitle>
          <EmptyDescription>{refused}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  if (!review) return <Skeleton className="h-96 w-full max-w-lg rounded-xl" />

  const { client, target } = review
  if (state === "done")
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CircleCheckIcon />
          </EmptyMedia>
          <EmptyTitle>{t("doneTitle", { name: client.name })}</EmptyTitle>
          <EmptyDescription>{t("doneBody")}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )

  return (
    <Card className="w-full max-w-lg">
      <CardHeader>
        <BotIcon className="size-8 text-muted-foreground" aria-hidden />
        <CardTitle>
          <h1 className="text-xl font-semibold break-words">
            {t("title", { name: client.name })}
          </h1>
        </CardTitle>
        <CardDescription>
          {t("body", {
            email: user.email,
            organization: user.organization.name,
          })}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Alert variant="warning">
            <TriangleAlertIcon />
            <AlertDescription>
              {t(`target.${target.kind}`, {
                name: client.name,
                target: target.name,
              })}
            </AlertDescription>
          </Alert>
          <AgentGrantFields
            value={grant}
            options={review}
            disabled={state === "sending"}
            onChange={setGrant}
          />
          <p className="text-sm text-muted-foreground">{t("note")}</p>
          {error && <FieldError>{error}</FieldError>}
        </FieldGroup>
      </CardContent>
      <CardFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          variant="ghost"
          className="w-full sm:w-auto"
          disabled={state === "sending"}
          onClick={() => window.location.assign(review.denyUrl)}
        >
          {tc("cancel")}
        </Button>
        <Button
          className="w-full sm:w-auto"
          disabled={state === "sending" || !isGrantComplete(grant)}
          onClick={() => void allow()}
        >
          {state === "sending" && <Spinner data-icon="inline-start" />}
          {t("allow")}
        </Button>
      </CardFooter>
    </Card>
  )
}
