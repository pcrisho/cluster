export const COMMENT_REACTION_EMOJIS = [
  "👍",
  "❤️",
  "🎉",
  "👀",
  "🤔",
  "✅",
  "🚀",
  "👎",
] as const

export interface CommentMentionUser {
  id: string
  email: string
  firstName: string
  lastName: string
  avatarUrl: string | null
}

export interface CommentReactionItem {
  emoji: string
  count: number
  reactedByMe: boolean
  users: { id: string; firstName: string; lastName: string }[]
}
