"use client"

import { memo, useCallback } from "react"
import { useRouter } from "next/navigation"
import type { HocuspocusProvider } from "@hocuspocus/provider"
import type * as Y from "yjs"
import { toast } from "sonner"
import { useTranslations } from "next-intl"

import { CollaborativeEditor } from "@/components/shared/rich-text-editor/CollaborativeEditor"
import { useKnowUploads } from "@/components/know/use-know-uploads"
import { getErrorMessage } from "@/lib/api"
import { knowApi } from "@/lib/know-api"

interface SpaceDescriptionEditorProps {
  ydoc: Y.Doc
  provider: HocuspocusProvider
  /** False for readers and while collab is unreachable. */
  editable: boolean
  spaceId: string
  spaceName?: string
  onPageCreated?: () => void
}

/**
 * The space description as a live document (`know.space`): managers write, readers follow.
 * Images and files go to the space (`/know/spaces/:id/images`, `/know/spaces/:id/documents`).
 */
export const SpaceDescriptionEditor = memo(function SpaceDescriptionEditor({
  ydoc,
  provider,
  editable,
  spaceId,
  spaceName,
  onPageCreated,
}: SpaceDescriptionEditorProps) {
  const t = useTranslations("know.space")
  const te = useTranslations("know.editor")
  const router = useRouter()
  const { onImageUpload, onFileUpload, fileGroups } = useKnowUploads({
    kind: "space",
    id: spaceId,
  })

  const handleCreatePage = useCallback(
    async (title: string) => {
      try {
        const created = await knowApi.createPage(spaceId, {
          title,
          status: "DRAFT",
        })
        const page = created.data
        toast(te("pageCreated"), {
          description: page.title,
          action: {
            label: te("open"),
            onClick: () => router.push(`/know/spaces/${spaceId}/${page.id}`),
          },
        })
        onPageCreated?.()
        return {
          id: page.id,
          title: page.title,
          spaceId,
          spaceName: spaceName ?? "",
        }
      } catch (err) {
        toast.error(
          err instanceof Error ? getErrorMessage(err) : te("createFailed")
        )
        return null
      }
    },
    [router, spaceId, spaceName, onPageCreated, te]
  )

  return (
    <CollaborativeEditor
      ydoc={ydoc}
      provider={provider}
      editable={editable}
      placeholder={t("descriptionPlaceholder")}
      onImageUpload={onImageUpload}
      onFileUpload={onFileUpload}
      fileGroups={fileGroups}
      onCreatePage={editable ? handleCreatePage : undefined}
    />
  )
})
