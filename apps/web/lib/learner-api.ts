import { useEffect, useState } from "react"
import { toast } from "sonner"
import { api, getErrorMessage, type AuthUser, type Locale } from "./api"
import { useAuth } from "./auth-context"

/** One of an external learner's organizations (docs/specs/grow/public-courses E2). */
export type LearnerOrganization = {
  id: string
  name: string
  /** The organization's public logo URL, or null. */
  logoUrl: string | null
  /** The organization this session acts in. */
  active: boolean
  /** Courses in progress there. */
  inProgress: number
}

/** An external learner's own account; joining and switching start sessions, so they live in auth-context. */
export const learnerApi = {
  organizations: () =>
    api.get<LearnerOrganization[]>("/auth/learner/organizations"),
  /** Names and language live on the account and reach every organization. */
  updateProfile: (data: {
    firstName?: string
    lastName?: string
    locale?: Locale | null
  }) => api.patch<{ user: AuthUser }>("/auth/learner/me", data),
}

/** The signed-in learner's organizations (null while loading) and a switch that reloads the app in another. */
export function useLearnerOrganizations() {
  const { switchOrganization } = useAuth()
  const [organizations, setOrganizations] = useState<
    LearnerOrganization[] | null
  >(null)
  const [switching, setSwitching] = useState(false)

  useEffect(() => {
    let current = true
    learnerApi
      .organizations()
      .then((list) => current && setOrganizations(list))
      .catch(() => current && setOrganizations([]))
    return () => {
      current = false
    }
  }, [])

  async function switchTo(organizationId: string) {
    setSwitching(true)
    try {
      await switchOrganization(organizationId)
      // A full load on purpose: the other organization's data, socket and counters must not stay.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/grow")
    } catch (err) {
      toast.error(getErrorMessage(err))
      setSwitching(false)
    }
  }

  return { organizations, switchTo, switching }
}
