"use client"

import { Building2Icon, CheckIcon, ChevronsUpDownIcon } from "lucide-react"
import { useTranslations } from "next-intl"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import type { UserRole } from "@/lib/api"
import { getImageUrl } from "@/lib/images"
import { useLearnerOrganizations } from "@/lib/learner-api"

function OrgLogo({ src }: { src: string | null }) {
  return (
    <Avatar className="size-8 rounded-lg after:rounded-lg">
      <AvatarImage
        src={src ?? undefined}
        alt=""
        className="rounded-lg bg-card object-contain"
      />
      <AvatarFallback className="rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
        <Building2Icon className="size-4" />
      </AvatarFallback>
    </Avatar>
  )
}

/** Sidebar header: the user's organization (one organization per user), with its logo when it has one. */
export function OrgHeader({
  name,
  role,
  logoUrl,
}: {
  name: string
  role: UserRole
  logoUrl: string | null
}) {
  const t = useTranslations("common.roles")
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton size="lg" className="pointer-events-none rounded-lg">
          <OrgLogo src={getImageUrl(logoUrl)} />
          <div className="grid flex-1 text-left text-sm leading-tight">
            <span className="truncate font-medium">{name}</span>
            <span className="truncate text-xs">{t(role)}</span>
          </div>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

/**
 * An external learner's organizations (docs/specs/grow/public-courses E2): the active one, and a switch to
 * another. Switching starts a session there and reloads the app, so nothing of the other organization stays.
 */
export function LearnerOrgSwitcher({ name }: { name: string }) {
  const t = useTranslations("shell.learner")
  const { isMobile } = useSidebar()
  const { organizations, switchTo, switching } = useLearnerOrganizations()
  const active = organizations?.find((o) => o.active)

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              className="rounded-lg data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            >
              <OrgLogo src={active?.logoUrl ?? null} />
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{name}</span>
                <span className="truncate text-xs">{t("role")}</span>
              </div>
              {switching ? (
                <Spinner className="ml-auto" />
              ) : (
                <ChevronsUpDownIcon className="ml-auto size-4" />
              )}
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-64 rounded-lg"
            side={isMobile ? "bottom" : "right"}
            align="start"
            sideOffset={4}
          >
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              {t("organizations")}
            </DropdownMenuLabel>
            {organizations === null ? (
              <div className="flex justify-center p-2">
                <Spinner />
              </div>
            ) : (
              organizations.map((org) => (
                <DropdownMenuItem
                  key={org.id}
                  disabled={switching}
                  onSelect={() => {
                    if (!org.active) switchTo(org.id)
                  }}
                  className="gap-2"
                >
                  <OrgLogo src={org.logoUrl} />
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-medium">{org.name}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {t("inProgress", { count: org.inProgress })}
                    </span>
                  </div>
                  {org.active && (
                    <CheckIcon className="size-4" aria-label={t("current")} />
                  )}
                </DropdownMenuItem>
              ))
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
