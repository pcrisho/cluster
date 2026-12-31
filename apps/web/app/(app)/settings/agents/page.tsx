"use client"

import { useTranslations } from "next-intl"

import { PageContainer, PageHeader } from "@/components/layout/page"
import { AgentsPanel } from "@/components/settings/agents/agents-panel"
import { useAuth } from "@/lib/auth-context"

export default function AgentsPage() {
  const t = useTranslations("settings.pages")
  const { user } = useAuth()
  if (!user) return null

  return (
    <PageContainer>
      <PageHeader
        title={t("agentsTitle")}
        description={t("agentsDescription")}
      />
      <AgentsPanel user={user} />
    </PageContainer>
  )
}
