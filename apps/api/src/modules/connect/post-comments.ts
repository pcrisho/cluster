import { UserRole } from "@prisma/client"
export {
  ALLOWED_REACTION_EMOJIS,
  MAX_MENTIONS_PER_COMMENT,
  extractMentionIds,
  formatCommentSnippet,
  groupReactions,
  isAllowedReactionEmoji,
  type AllowedReactionEmoji,
  type ReactionRow,
  type ReactionSummary,
} from "../../common/comments"

export const MAX_POST_COMMENT_LENGTH = 4000

/** Only the original author may edit a feed comment. */
export function canEditPostComment(userId: string, authorId: string): boolean {
  return userId === authorId
}

/** Only the comment author or an organization ADMIN may delete a feed comment. */
export function canDeletePostComment(
  user: { id: string; role: UserRole | string },
  authorId: string,
): boolean {
  return user.id === authorId || user.role === UserRole.ADMIN
}

export interface PostCommentNotificationInput {
  actorId: string
  kind: "root" | "reply"
  mentionedUserIds: readonly string[]
  threadParticipantIds?: readonly string[]
  postAuthorId: string
  /**
   * Set of active user IDs allowed to read the post.
   * All candidate IDs must belong to this set (which already excludes inactive / cross-org users).
   */
  readableUserIds: ReadonlySet<string>
}

export interface PostCommentNotificationRecipients {
  mentioned: string[]
  replied: string[]
  created: string[]
}

/**
 * Deduplicates notification targets with priority `mentioned > replied > created`,
 * always excluding the actor and anyone without read access to the post.
 */
export function selectPostCommentRecipients(
  input: PostCommentNotificationInput,
): PostCommentNotificationRecipients {
  const seen = new Set<string>([input.actorId])
  const take = (ids: readonly string[]): string[] => {
    const out: string[] = []
    for (const id of ids) {
      if (seen.has(id) || !input.readableUserIds.has(id)) continue
      seen.add(id)
      out.push(id)
    }
    return out
  }

  const mentioned = take(input.mentionedUserIds)
  const replied = input.kind === "reply" ? take(input.threadParticipantIds ?? []) : []
  const created = take([input.postAuthorId])

  return { mentioned, replied, created }
}
