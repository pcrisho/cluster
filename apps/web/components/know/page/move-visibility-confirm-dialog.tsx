"use client"

import { useTranslations } from "next-intl"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import type { InheritanceChange } from "@/lib/page-access-move"
import { pageTitle } from "@/lib/page-title"

interface MoveVisibilityConfirmDialogProps {
  open: boolean
  pageName: string
  targetName: string | null
  change: InheritanceChange | null
  onCancel: () => void
  onConfirm: () => void
}

/** Confirms a page move when it changes the effective inherited restriction (D5-A). */
export function MoveVisibilityConfirmDialog({
  open,
  pageName,
  targetName,
  change,
  onCancel,
  onConfirm,
}: MoveVisibilityConfirmDialogProps) {
  const t = useTranslations("know.moveConfirm")
  const tc = useTranslations("common")

  const description = !change
    ? ""
    : change.kind === "entering"
      ? t("entering", {
          page: pageTitle(pageName),
          target: pageTitle(targetName ?? change.ancestor.title),
          ancestor: pageTitle(change.ancestor.title),
        })
      : change.kind === "leaving"
        ? t("leaving", {
            page: pageTitle(pageName),
            ancestor: pageTitle(change.ancestor.title),
          })
        : t("switching", {
            page: pageTitle(pageName),
            target: pageTitle(targetName ?? change.to.title),
            from: pageTitle(change.from.title),
            to: pageTitle(change.to.title),
          })

  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("title")}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onCancel}>
            {tc("cancel")}
          </AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>
            {t("confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
