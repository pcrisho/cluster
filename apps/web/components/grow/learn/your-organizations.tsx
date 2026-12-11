"use client"

import { useState } from "react"
import { Building2Icon } from "lucide-react"
import { useTranslations } from "next-intl"

import { useLearnerOrganizations } from "@/lib/learner-api"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"

/** An external learner's other organizations, one click to switch (docs/specs/grow/public-courses E2). Hidden with one. */
export function YourOrganizations() {
  const t = useTranslations("shell.learner")
  const { organizations, switchTo, switching } = useLearnerOrganizations()
  const [target, setTarget] = useState<string | null>(null)
  if (!organizations || organizations.length < 2) return null

  return (
    <section
      aria-labelledby="organizations-heading"
      className="flex flex-col gap-3"
    >
      <h2 id="organizations-heading" className="text-base font-semibold">
        {t("organizations")}
      </h2>
      <ul className="divide-y rounded-lg border">
        {organizations.map((org) => (
          <li key={org.id} className="flex items-center gap-3 px-4 py-3">
            <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
              {org.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- the API's public logo, not a static asset
                <img
                  src={org.logoUrl}
                  alt=""
                  className="size-full bg-card object-contain"
                />
              ) : (
                <Building2Icon className="size-4" aria-hidden />
              )}
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-medium">{org.name}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {t("inProgress", { count: org.inProgress })}
              </span>
            </div>
            {org.active ? (
              <Badge variant="muted">{t("current")}</Badge>
            ) : (
              <Button
                variant="outline"
                size="sm"
                disabled={switching}
                aria-busy={(switching && target === org.id) || undefined}
                onClick={() => {
                  setTarget(org.id)
                  void switchTo(org.id)
                }}
              >
                {switching && target === org.id && (
                  <Spinner data-icon="inline-start" />
                )}
                {t("switch")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
