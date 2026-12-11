"use client"

import { ShieldXIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { PageContainer, PageEmpty, PageHeader } from "@/components/layout/page"
import { LearnersPanel } from "@/components/instance/learners-panel"
import { useAuth } from "@/lib/auth-context"

export default function LearnersPage() {
  const t = useTranslations("settings.pages")
  const { user } = useAuth()

  return (
    <PageContainer width="wide">
      {user?.isSuperAdmin ? (
        <>
          <PageHeader
            title={t("learnersTitle")}
            description={t("learnersDescription")}
          />
          <LearnersPanel />
        </>
      ) : (
        <PageEmpty
          icon={<ShieldXIcon className="size-6 text-muted-foreground" />}
          title={t("restricted")}
          description={t("instanceOnly")}
        />
      )}
    </PageContainer>
  )
}
