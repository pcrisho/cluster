import { api, requestFile } from "./api"
import type { CommentsPolicy } from "./know-comments-api"
import type { Principal, PrincipalType } from "./org-api"

export type SpaceIconType = "LUCIDE" | "EMOJI"
export type PageStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED"
export type AccessRole = "VIEWER" | "EDITOR" | "MANAGER"
export type PageAccessRole = "VIEWER" | "EDITOR"
export interface AccessEntry {
  id: string
  role: AccessRole
  principal: Principal
}
export interface PageAccessEntry {
  id: string
  role: PageAccessRole
  principal: Principal
}
export interface RestrictedAncestor {
  id: string
  title: string
}
export interface PageAccessSummary {
  restricted: boolean
  inheritedFrom: RestrictedAncestor[]
  spaceRestricted: boolean
  entries: PageAccessEntry[]
  hiddenCount: number
}

export interface Space {
  id: string
  name: string
  icon: string
  iconType: SpaceIconType
  emoji: string | null
  descriptionContent: unknown | null
  /** Only administrators and the people in the access list can read a restricted space. */
  restricted: boolean
  commentsEnabled?: boolean
  /** What the signed-in user can do here. */
  myRole: AccessRole
  organizationId: string
  createdBy: string
  createdByUser?: { id: string; firstName: string; lastName: string } | null
  createdAt: string
  updatedAt: string
  _count?: { pages: number }
}

export interface UpdateSpacePayload {
  name?: string
  icon?: string | null
  iconType?: SpaceIconType
  emoji?: string | null
  restricted?: boolean
  commentsEnabled?: boolean
}

export interface UploadedImage {
  key: string
  url: string
}

export type PageIconType = "LUCIDE" | "EMOJI"
/** DOCUMENT pages hold a rich-text body; WHITEBOARD pages hold one Excalidraw board. */
export type PageKind = "DOCUMENT" | "WHITEBOARD"

/** An Excalidraw board: a WHITEBOARD page's (standalone) or one embedded in a document. */
export interface Whiteboard {
  id: string
  pageId: string
  isStandalone: boolean
  title: string
  scene: unknown
  previewRevision: number
  updatedAt: string
}

export interface PageTreeNode {
  id: string
  title: string
  kind?: PageKind
  /** The board of a WHITEBOARD page. */
  whiteboardId?: string
  status: PageStatus
  order: number
  parentId: string | null
  authorId: string
  restricted?: boolean
  commentsEnabled?: boolean
  commentsPolicy?: CommentsPolicy
  inheritedRestricted?: boolean
  myRole?: AccessRole
  createdAt: string
  updatedAt: string
  publishedAt: string | null
  iconType: PageIconType
  icon: string | null
  emoji: string | null
  author: { id: string; firstName: string; lastName: string }
  lastEditedBy: { id: string; firstName: string; lastName: string } | null
  _count: { children: number; versions: number }
}

export interface PageBacklink {
  id: string
  title: string
  status: PageStatus
  iconType: PageIconType
  icon: string | null
  emoji: string | null
  spaceId: string
  spaceName: string
  updatedAt: string
}

export interface PageDetail {
  id: string
  title: string
  content: unknown
  kind?: PageKind
  /** The board of a WHITEBOARD page. */
  whiteboardId?: string
  status: PageStatus
  order: number
  spaceId: string
  parentId: string | null
  iconType: PageIconType
  icon: string | null
  emoji: string | null
  authorId: string
  restricted?: boolean
  commentsEnabled?: boolean
  commentsPolicy?: CommentsPolicy
  inheritedRestricted?: boolean
  inheritedFrom?: RestrictedAncestor[]
  myRole?: AccessRole
  createdAt: string
  updatedAt: string
  publishedAt: string | null
  space: Pick<
    Space,
    "id" | "name" | "icon" | "iconType" | "emoji" | "myRole" | "commentsEnabled"
  >
  author: {
    id: string
    firstName: string
    lastName: string
    avatarUrl: string | null
  }
  tags: { tag: { id: string; name: string } }[]
  _count: {
    versions: number
    children: number
    comments?: number
    openComments?: number
  }
}

/** A saved version as listed: no body. */
export interface PageVersionSummary {
  id: string
  pageId: string
  title: string
  authorId: string
  createdAt: string
  version: number
  /** The name a person gave it; null for a copy Cluster kept on its own. */
  label: string | null
  author: { id: string; firstName: string; lastName: string }
}

export interface PageVersion extends PageVersionSummary {
  content: unknown
}

export interface Tag {
  id: string
  name: string
  organizationId: string
  _count?: { pages: number }
}

export interface SearchResult {
  id: string
  title: string
  status: string
  updatedAt: string
  space: { id: string; name: string }
  author: { id: string; firstName: string; lastName: string }
  _count: { versions: number }
}

export interface ApiResponse<T> {
  success: boolean
  data: T
}

export const knowApi = {
  // Spaces
  getSpaces: (search?: string) => {
    const params = search ? `?search=${encodeURIComponent(search)}` : ""
    return api.get<ApiResponse<Space[]>>(`/know/spaces${params}`)
  },

  getSpace: (id: string) => api.get<ApiResponse<Space>>(`/know/spaces/${id}`),

  createSpace: (data: {
    name: string
    icon?: string
    iconType?: SpaceIconType
    emoji?: string
    descriptionContent?: unknown
    restricted?: boolean
  }) => api.post<ApiResponse<Space>>("/know/spaces", data),

  updateSpace: (id: string, data: UpdateSpacePayload) =>
    api.patch<ApiResponse<Space>>(`/know/spaces/${id}`, data),

  deleteSpace: (id: string) => api.del<ApiResponse<null>>(`/know/spaces/${id}`),

  // Sharing (managers of the space and administrators)
  getAccess: (spaceId: string) =>
    api.get<{
      restricted: boolean
      entries: AccessEntry[]
      hiddenCount: number
    }>(`/know/spaces/${spaceId}/access`),

  addAccess: (
    spaceId: string,
    data: {
      principalType: PrincipalType
      principalId: string
      role: AccessRole
    }
  ) => api.post<AccessEntry>(`/know/spaces/${spaceId}/access`, data),

  setAccessRole: (spaceId: string, entryId: string, role: AccessRole) =>
    api.patch<AccessEntry>(`/know/spaces/${spaceId}/access/${entryId}`, {
      role,
    }),

  removeAccess: (spaceId: string, entryId: string) =>
    api.del<void>(`/know/spaces/${spaceId}/access/${entryId}`),

  // Per-page sharing (space managers and administrators)
  getPageAccess: (pageId: string) =>
    api.get<PageAccessSummary>(`/know/pages/${pageId}/access`),

  setPageRestricted: (pageId: string, restricted: boolean) =>
    api.patch<PageAccessSummary>(`/know/pages/${pageId}/access`, {
      restricted,
    }),

  addPageAccess: (
    pageId: string,
    data: {
      principalType: PrincipalType
      principalId: string
      role: PageAccessRole
    }
  ) => api.post<PageAccessEntry>(`/know/pages/${pageId}/access`, data),

  setPageAccessRole: (pageId: string, entryId: string, role: PageAccessRole) =>
    api.patch<PageAccessEntry>(`/know/pages/${pageId}/access/${entryId}`, {
      role,
    }),

  removePageAccess: (pageId: string, entryId: string) =>
    api.del<void>(`/know/pages/${pageId}/access/${entryId}`),

  // Pages
  getPageTree: (spaceId: string) =>
    api.get<ApiResponse<PageTreeNode[]>>(`/know/spaces/${spaceId}/pages`),

  getPage: (id: string) =>
    api.get<ApiResponse<PageDetail>>(`/know/pages/${id}`),

  getPageBacklinks: (id: string) =>
    api.get<ApiResponse<PageBacklink[]>>(`/know/pages/${id}/backlinks`),

  createPage: (
    spaceId: string,
    data: {
      title: string
      content?: unknown
      status?: string
      parentId?: string
      tagIds?: string[]
      iconType?: PageIconType
      icon?: string
      emoji?: string
      kind?: PageKind
    }
  ) => api.post<ApiResponse<PageDetail>>(`/know/spaces/${spaceId}/pages`, data),

  // Whiteboards (embedded boards, pasted images, previews)
  createWhiteboard: (pageId: string, title?: string) =>
    api.post<
      ApiResponse<
        Pick<Whiteboard, "id" | "pageId" | "title" | "previewRevision">
      >
    >(`/know/pages/${pageId}/whiteboards`, title ? { title } : {}),

  getWhiteboard: (id: string) =>
    api.get<ApiResponse<Whiteboard>>(`/know/whiteboards/${id}`),

  /** Stores an image pasted on the board once per Excalidraw file id. */
  uploadWhiteboardAsset: (
    id: string,
    fileId: string,
    file: Blob,
    name: string
  ) => {
    const form = new FormData()
    form.append("fileId", fileId)
    form.append("file", file, name)
    return api.upload<
      ApiResponse<{ fileId: string; mimetype: string; size: number }>
    >(`/know/whiteboards/${id}/assets`, form)
  },

  getWhiteboardAsset: (id: string, fileId: string) =>
    requestFile(`/know/whiteboards/${id}/assets/${encodeURIComponent(fileId)}`),

  putWhiteboardPreview: (id: string, lightSvg: string, darkSvg: string) =>
    api.put<ApiResponse<{ previewRevision: number }>>(
      `/know/whiteboards/${id}/preview`,
      { lightSvg, darkSvg }
    ),

  // Title and body are not here: the API rejects them; they travel through the live document.
  updatePage: (
    id: string,
    data: {
      status?: string
      tagIds?: string[]
      iconType?: PageIconType
      icon?: string | null
      emoji?: string | null
      commentsEnabled?: boolean
    }
  ) =>
    api.patch<ApiResponse<PageDetail> & { versionSaved?: boolean }>(
      `/know/pages/${id}`,
      data
    ),

  /** `parentId` null moves to the root; omitted keeps the parent and only reorders. */
  movePage: (id: string, data: { parentId?: string | null; index: number }) =>
    api.patch<{ success: boolean }>(`/know/pages/${id}/move`, data),

  deletePage: (id: string) => api.del<ApiResponse<null>>(`/know/pages/${id}`),

  // Inline images embedded in the page body
  uploadPageImage: (pageId: string, file: File) => {
    const form = new FormData()
    form.append("file", file)
    return api.upload<ApiResponse<UploadedImage>>(
      `/know/pages/${pageId}/images`,
      form
    )
  },

  uploadSpaceImage: (spaceId: string, file: File) => {
    const form = new FormData()
    form.append("file", file)
    return api.upload<ApiResponse<UploadedImage>>(
      `/know/spaces/${spaceId}/images`,
      form
    )
  },

  deletePageImage: (pageId: string, key: string) =>
    api.del<ApiResponse<null>>(
      `/know/pages/${pageId}/images?key=${encodeURIComponent(key)}`
    ),

  // Markdown
  importMarkdown: (
    spaceId: string,
    data: { markdown: string; title?: string; parentId?: string }
  ) =>
    api.post<ApiResponse<PageDetail> & { dropped: string[] }>(
      `/know/spaces/${spaceId}/pages/import`,
      data
    ),

  exportPage: (id: string) =>
    api.get<
      ApiResponse<{ filename: string; markdown: string; lost: string[] }>
    >(`/know/pages/${id}/export`),

  // Versions
  createPageVersion: (pageId: string, label: string) =>
    api.post<ApiResponse<PageVersion>>(`/know/pages/${pageId}/versions`, {
      label,
    }),

  labelPageVersion: (pageId: string, versionId: string, label: string | null) =>
    api.patch<ApiResponse<Omit<PageVersionSummary, "author">>>(
      `/know/pages/${pageId}/versions/${versionId}`,
      { label }
    ),

  getPageVersions: (pageId: string) =>
    api.get<ApiResponse<PageVersionSummary[]>>(
      `/know/pages/${pageId}/versions`
    ),

  getPageVersion: (pageId: string, versionId: string) =>
    api.get<ApiResponse<PageVersion>>(
      `/know/pages/${pageId}/versions/${versionId}`
    ),

  restorePageVersion: (pageId: string, versionId: string) =>
    api.post<ApiResponse<PageDetail>>(
      `/know/pages/${pageId}/restore/${versionId}`,
      {}
    ),

  // Tags
  getTags: () => api.get<ApiResponse<Tag[]>>("/know/tags"),

  createTag: (name: string) =>
    api.post<ApiResponse<Tag>>("/know/tags", { name }),

  deleteTag: (id: string) => api.del<ApiResponse<null>>(`/know/tags/${id}`),

  // Search
  search: (q: string, spaceId?: string) => {
    const params = new URLSearchParams({ q })
    if (spaceId) params.set("spaceId", spaceId)
    return api.get<ApiResponse<SearchResult[]>>(`/know/search?${params}`)
  },
}
