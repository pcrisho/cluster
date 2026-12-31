/**
 * Public types for the transversal `documents` module.
 *
 * These mirror the backend's `documents` service shape and are
 * shared by every consumer (KNOW today, GROW tomorrow). The
 * transversal module is the single source of truth; consumers
 * import from here rather than re-defining the shape.
 */

export interface DocumentVersion {
  id: string
  documentId: string
  version: number
  mimetype: string
  size: number
  key: string
  authorId: string
  note: string | null
  createdAt: string
  author?: {
    id: string
    firstName: string
    lastName: string
  }
}

export interface DocumentListItem {
  id: string
  /** Exactly one of the two is set. */
  pageId: string | null
  spaceId: string | null
  name: string
  versionsCount: number
  currentVersion: {
    id: string
    version: number
    mimetype: string
    size: number
    url: string
  }
  createdById: string
  /** Who uploaded the current version; only in the space's file list. */
  updatedBy?: { firstName: string; lastName: string } | null
  createdAt: string
  updatedAt: string
}

/** One file with what the reader may do with it. */
export interface DocumentDetail extends DocumentListItem {
  canWrite: boolean
  /** False when the instance turned its code file group off: it can be read, not edited. */
  formatEnabled: boolean
}

/** A file found by name, with where it is. */
export interface FileSearchResult {
  id: string
  name: string
  mimetype: string
  size: number
  versionId: string
  updatedAt: string
  pageId: string | null
  pageTitle: string | null
  spaceId: string
  spaceName: string
}

/** Every documents route answers `{ success, data }`. */
export interface DocumentEnvelope<T> {
  success: boolean
  data: T
}

export interface DocumentVersionCreated {
  id: string
  version: number
  mimetype: string
  size: number
  url: string
}

export interface DocumentVersionRestored {
  id: string
  currentVersionId: string
}

export interface PageMentionSearchResult {
  id: string
  title: string
  spaceId: string
  spaceName: string
  iconType?: "LUCIDE" | "EMOJI"
  icon?: string | null
  emoji?: string | null
  updatedAt: string
  archived: boolean
}

export interface ResolvedPageMention {
  id: string
  title: string
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED"
  iconType: "LUCIDE" | "EMOJI"
  icon: string | null
  emoji: string | null
  spaceId: string
  spaceName: string
  archived: boolean
}
