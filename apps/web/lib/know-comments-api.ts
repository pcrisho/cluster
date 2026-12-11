import { api } from "./api"

export const ALLOWED_REACTION_EMOJIS = [
  "👍",
  "❤️",
  "🎉",
  "👀",
  "🤔",
  "✅",
  "🚀",
  "👎",
] as const

export type CommentsReadOnlyReason =
  | "FEATURE_DISABLED"
  | "PAGE_ARCHIVED"
  | "SPACE_DISABLED"
  | "PAGE_DISABLED"

export interface CommentsPolicy {
  instanceAllowed: boolean
  orgEnabled: boolean
  spaceEnabled: boolean
  pageEnabled: boolean
  featureEnabled: boolean
  canComment: boolean
  readOnlyReason: CommentsReadOnlyReason | null
}

export interface PageCommentAuthor {
  id: string
  firstName: string
  lastName: string
  avatarUrl: string | null
}

export interface PageCommentAnchor {
  quote: string
  prefix: string | null
  suffix: string | null
  relStart: string | null
  relEnd: string | null
}

export interface PageCommentReaction {
  emoji: string
  count: number
  reactedByMe: boolean
  users: { id: string; firstName: string; lastName: string }[]
}

export interface PageCommentItem {
  id: string
  pageId: string
  parentId: string | null
  body: string
  mentionedUserIds: string[]
  author: PageCommentAuthor
  editedAt: string | null
  createdAt: string
  updatedAt: string
  reactions: PageCommentReaction[]
  canEdit: boolean
  canDelete: boolean
}

export interface PageCommentThread extends PageCommentItem {
  anchor: PageCommentAnchor | null
  resolvedAt: string | null
  resolvedBy: PageCommentAuthor | null
  canResolve: boolean
  replies: PageCommentItem[]
}

export interface PageCommentsResponse {
  policy: CommentsPolicy
  counts: { open: number; resolved: number }
  threads: PageCommentThread[]
}

export interface MentionableUser {
  id: string
  firstName: string
  lastName: string
  email: string
  avatarUrl: string | null
}

export type CommentFilterStatus = "open" | "resolved" | "all"

export const knowCommentsApi = {
  list(pageId: string, status: CommentFilterStatus = "open") {
    return api.get<{ success: boolean; data: PageCommentsResponse }>(
      `/know/pages/${pageId}/comments?status=${status}`
    )
  },

  createThread(
    pageId: string,
    payload: {
      body: string
      mentionUserIds?: string[]
      anchor?: {
        quote: string
        prefix?: string
        suffix?: string
        relStart?: string
        relEnd?: string
      }
    }
  ) {
    return api.post<{ success: boolean; data: PageCommentThread }>(
      `/know/pages/${pageId}/comments`,
      payload
    )
  },

  createReply(
    pageId: string,
    threadId: string,
    payload: { body: string; mentionUserIds?: string[] }
  ) {
    return api.post<{ success: boolean; data: PageCommentItem }>(
      `/know/pages/${pageId}/comments/${threadId}/replies`,
      payload
    )
  },

  update(
    pageId: string,
    commentId: string,
    payload: { body: string; mentionUserIds?: string[] }
  ) {
    return api.patch<{ success: boolean; data: PageCommentItem }>(
      `/know/pages/${pageId}/comments/${commentId}`,
      payload
    )
  },

  resolve(pageId: string, threadId: string, resolved: boolean) {
    return api.patch<{ success: boolean; data: PageCommentThread }>(
      `/know/pages/${pageId}/comments/${threadId}/resolve`,
      { resolved }
    )
  },

  remove(pageId: string, commentId: string) {
    return api.del<void>(`/know/pages/${pageId}/comments/${commentId}`)
  },

  toggleReaction(pageId: string, commentId: string, emoji: string) {
    return api.post<{
      success: boolean
      data: {
        commentId: string
        parentId: string | null
        reactions: PageCommentReaction[]
      }
    }>(`/know/pages/${pageId}/comments/${commentId}/reactions`, { emoji })
  },

  mentionables(pageId: string, q?: string) {
    const qs = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""
    return api.get<{ success: boolean; data: MentionableUser[] }>(
      `/know/pages/${pageId}/comments/mentionables${qs}`
    )
  },
}
