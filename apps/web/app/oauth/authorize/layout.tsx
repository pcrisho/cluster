import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata.pages.oauth")
  return { title: t("title"), robots: { index: false } }
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
