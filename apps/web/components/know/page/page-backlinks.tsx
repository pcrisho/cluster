"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Link2Icon } from "lucide-react"
import { useTranslations } from "next-intl"

import { EntityGlyph } from "@/components/shared/entity-glyph"
import { Badge } from "@/components/ui/badge"
import { knowApi, type PageBacklink } from "@/lib/know-api"
import { pageTitle } from "@/lib/page-title"

interface PageBacklinksProps {
  pageId: string
  currentSpaceId: string
}

/**
 * Pages that link to the current page via a `pageMention` chip. Hidden when empty so pages with
 * no incoming links stay uncluttered.
 */
export function PageBacklinks({ pageId, currentSpaceId }: PageBacklinksProps) {
  const t = useTranslations("know.editor")
  const ts = useTranslations("know.status")
  const [backlinks, setBacklinks] = useState<PageBacklink[]>([])

  useEffect(() => {
    let cancelled = false
    void knowApi
      .getPageBacklinks(pageId)
      .then((res) => {
        if (!cancelled) setBacklinks(res.data)
      })
      .catch(() => {
        if (!cancelled) setBacklinks([])
      })
    return () => {
      cancelled = true
    }
  }, [pageId])

  if (backlinks.length === 0) return null

  return (
    <section
      aria-label={t("backlinksTitle")}
      className="border-t border-border/70 pt-6"
    >
      <div className="mb-3 flex items-center gap-2">
        <Link2Icon className="size-4 text-muted-foreground" />
        <h2 className="text-sm font-medium text-foreground">
          {t("backlinksTitle")}
        </h2>
        <span className="text-xs text-muted-foreground">
          {backlinks.length}
        </span>
      </div>
      <ul className="grid gap-1 sm:grid-cols-2">
        {backlinks.map((item) => (
          <li key={item.id}>
            <Link
              href={`/know/spaces/${item.spaceId}/${item.id}`}
              className="flex items-center gap-2 rounded-md border border-transparent px-2.5 py-2 text-sm text-foreground transition-colors hover:border-border hover:bg-accent/50"
            >
              <EntityGlyph
                iconType={item.iconType}
                icon={item.icon}
                emoji={item.emoji}
                className="size-4 shrink-0 text-muted-foreground"
              />
              <span className="min-w-0 flex-1 truncate font-medium">
                {pageTitle(item.title)}
              </span>
              {item.spaceId !== currentSpaceId && (
                <span className="max-w-28 shrink-0 truncate text-xs text-muted-foreground">
                  {item.spaceName}
                </span>
              )}
              {item.status !== "PUBLISHED" && (
                <Badge variant="outline" className="shrink-0 text-xs">
                  {ts(item.status)}
                </Badge>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
