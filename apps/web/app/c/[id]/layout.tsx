import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata.pages.publicCourse")
  // Reached by direct link only for now (docs/specs/grow/public-courses E6).
  return {
    title: t("title"),
    description: t("description"),
    robots: { index: false, follow: false },
  }
}

export default function PublicCourseLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return children
}
