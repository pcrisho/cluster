"use client"

import { useTranslations } from "next-intl"

import { PageContainer, PageHeader } from "@/components/layout/page"
import { RequireAdmin } from "@/components/shared/require-admin"
import { ExternalsPanel } from "@/components/settings/externals-panel"

export default function ExternalsPage() {
  const t = useTranslations("settings.pages")
  return (
    <PageContainer width="wide">
      <RequireAdmin>
        <PageHeader
          title={t("externalsTitle")}
          description={t("externalsDescription")}
        />
        <ExternalsPanel />
      </RequireAdmin>
    </PageContainer>
  )
}
