"use client"

import { createContext, useContext, type ReactNode } from "react"

import { useAuth } from "@/lib/auth-context"
import { useNotifications } from "@/lib/use-notifications"

type Notifications = ReturnType<typeof useNotifications>

const NotificationsContext = createContext<Notifications | null>(null)

/** The one socket and poller behind the sidebar entry and the header dot. */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth()
  const value = useNotifications(isAuthenticated)
  return (
    <NotificationsContext.Provider value={value}>
      {children}
    </NotificationsContext.Provider>
  )
}

export function useNotificationsContext(): Notifications {
  const value = useContext(NotificationsContext)
  if (!value) throw new Error("NotificationsProvider is missing")
  return value
}
