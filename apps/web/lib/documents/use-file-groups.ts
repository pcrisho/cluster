import { useAuth } from "@/lib/auth-context"
import type { FileGroup } from "@/lib/documents/file-types"

const NONE: readonly FileGroup[] = []

/** The code file groups the instance accepts in KNOW (docs/specs/know/code-files). */
export function useFileGroups(): readonly FileGroup[] {
  return useAuth().user?.organization.knowFileGroups ?? NONE
}
