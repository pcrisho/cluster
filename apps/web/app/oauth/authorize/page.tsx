"use client"

import { Suspense, useEffect } from "react"
import { useRouter, useSearchParams } from "next/navigation"

import { OAuthConsent } from "@/components/settings/agents/oauth-consent"
import { ClusterWordmark } from "@/components/shared/cluster-wordmark"
import { useAuth } from "@/lib/auth-context"

export default function OAuthAuthorizePage() {
  return (
    <Suspense>
      <Authorize />
    </Suspense>
  )
}

/** Where an AI agent sends the person to allow it (docs/specs/mcp/know-agents R-14). Signs them in first. */
function Authorize() {
  const query = useSearchParams().toString()
  const { user, isLoading } = useAuth()
  const router = useRouter()

  useEffect(() => {
    if (!isLoading && !user)
      router.replace(
        `/login?next=${encodeURIComponent(`/oauth/authorize?${query}`)}`
      )
  }, [isLoading, user, router, query])

  return (
    <div className="flex min-h-svh flex-col bg-background">
      <header className="p-6">
        <ClusterWordmark
          label="Cluster"
          className="h-8 w-auto text-foreground"
        />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pb-16 sm:items-center">
        {user && <OAuthConsent user={user} query={query} />}
      </main>
    </div>
  )
}
