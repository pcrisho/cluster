"use client"

import { useState } from "react"
import { usePathname } from "next/navigation"
import { BellIcon } from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { CountBadge } from "@/components/ui/count-badge"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import { getErrorMessage } from "@/lib/api"
import { NotificationList } from "./notification-list"
import { useNotificationsContext } from "./notifications-provider"

/** "Notifications" entry under Search; the list opens beside the sidebar (above it on mobile). */
export function SidebarNotifications() {
  const t = useTranslations("notifications")
  const { isMobile } = useSidebar()
  const {
    notifications,
    unreadCount,
    isLoading,
    error,
    markRead,
    markAllRead,
    refresh,
  } = useNotificationsContext()
  const [open, setOpen] = useState(false)
  // Opening a notification navigates; the popover closes with the page it was opened on.
  const pathname = usePathname()
  const [openedOn, setOpenedOn] = useState(pathname)
  if (pathname !== openedOn) {
    setOpenedOn(pathname)
    setOpen(false)
  }

  const handleMarkRead = async (id: string) => {
    try {
      await markRead(id)
    } catch (err) {
      toast.error(
        (err instanceof Error && getErrorMessage(err)) || t("markFailed")
      )
      throw err
    }
  }

  return (
    <SidebarMenuItem>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <SidebarMenuButton tooltip={t("title")} isActive={open}>
            {/* The count sits on the icon, as on Courses, so it shows with the sidebar collapsed too. */}
            <span className="relative flex shrink-0">
              <BellIcon />
              {unreadCount > 0 && (
                <CountBadge aria-hidden="true" className="-top-2 -right-2">
                  {unreadCount > 99 ? t("more") : unreadCount}
                </CountBadge>
              )}
            </span>
            <span>{t("title")}</span>
            {unreadCount > 0 && (
              <span className="sr-only">
                {t("unreadCount", { count: unreadCount })}
              </span>
            )}
          </SidebarMenuButton>
        </PopoverTrigger>
        <PopoverContent
          side={isMobile ? "bottom" : "right"}
          align="start"
          className="w-[min(360px,calc(100vw-2rem))] p-0"
        >
          <div className="border-b px-4 py-2.5">
            <h3 className="text-sm font-semibold">{t("title")}</h3>
          </div>
          <NotificationList
            notifications={notifications}
            unreadCount={unreadCount}
            isLoading={isLoading}
            error={error}
            onMarkRead={handleMarkRead}
            onMarkAllRead={markAllRead}
            onRetry={refresh}
          />
        </PopoverContent>
      </Popover>
    </SidebarMenuItem>
  )
}
