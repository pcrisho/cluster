"use client"

import { ChevronDownIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import type { PageDetail, PageStatus } from "@/lib/know-api"
import type { Tone } from "@/lib/tone"
import { Button } from "@/components/ui/button"
import {
  ButtonGroup,
  ButtonGroupSeparator,
  ButtonGroupText,
} from "@/components/ui/button-group"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { StatusBadge } from "@/components/ui/status-badge"

const TONE: Record<PageStatus, Tone> = {
  DRAFT: "warning",
  PUBLISHED: "success",
  ARCHIVED: "neutral",
}

const STATUSES: PageStatus[] = ["PUBLISHED", "DRAFT", "ARCHIVED"]

interface PageStatusControlProps {
  page: Pick<PageDetail, "status">
  canEdit: boolean
  onStatusChange: (status: PageStatus) => void
}

/** The page's status and, for editors, how to change it: a split button (Publish / Restore + menu) or the status as a menu button. */
export function PageStatusControl({
  page,
  canEdit,
  onStatusChange,
}: PageStatusControlProps) {
  const t = useTranslations("know.status")
  const { status } = page

  if (!canEdit) {
    return status === "PUBLISHED" ? null : (
      <StatusBadge tone={TONE[status]}>{t(status)}</StatusBadge>
    )
  }

  const menu = (
    <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-2rem)]">
      <DropdownMenuRadioGroup
        value={status}
        onValueChange={(v) => onStatusChange(v as PageStatus)}
      >
        {STATUSES.map((s) => (
          <DropdownMenuRadioItem key={s} value={s} className="py-1.5">
            <span className="flex flex-col">
              <span>{t(s)}</span>
              <span className="text-xs text-muted-foreground">
                {t(`${s}_hint`)}
              </span>
            </span>
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  )

  return (
    <ButtonGroup className="shrink-0">
      {status === "PUBLISHED" ? (
        <>
          <ButtonGroupText className="h-7 gap-1 bg-background text-[0.8rem]">
            <span aria-hidden className="size-1.5 rounded-full bg-success" />
            {t("PUBLISHED")}
          </ButtonGroupText>
          <ButtonGroupSeparator />
        </>
      ) : (
        <>
          <Button size="sm" onClick={() => onStatusChange("PUBLISHED")}>
            {status === "ARCHIVED" ? t("restore") : t("publish")}
          </Button>
          <ButtonGroupSeparator className="bg-primary-foreground/30" />
        </>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon-sm"
            variant={status === "PUBLISHED" ? "outline" : "default"}
            aria-label={t("change")}
          >
            <ChevronDownIcon />
          </Button>
        </DropdownMenuTrigger>
        {menu}
      </DropdownMenu>
    </ButtonGroup>
  )
}
