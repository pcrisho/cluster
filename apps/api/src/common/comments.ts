export const ALLOWED_REACTION_EMOJIS = [
  "👍",
  "❤️",
  "🎉",
  "👀",
  "🤔",
  "✅",
  "🚀",
  "👎",
] as const;

export type AllowedReactionEmoji = (typeof ALLOWED_REACTION_EMOJIS)[number];

const ALLOWED_SET = new Set<string>(ALLOWED_REACTION_EMOJIS);

export const MAX_MENTIONS_PER_COMMENT = 20;

export function isAllowedReactionEmoji(
  emoji: string,
): emoji is AllowedReactionEmoji {
  return ALLOWED_SET.has(emoji);
}

export interface ReactionRow {
  emoji: string;
  userId: string;
  user: { id: string; firstName: string; lastName: string };
}

export interface ReactionSummary {
  emoji: string;
  count: number;
  reactedByMe: boolean;
  users: { id: string; firstName: string; lastName: string }[];
}

/** Groups raw reaction rows by emoji in curated order, marking whether the caller reacted. */
export function groupReactions(
  rows: readonly ReactionRow[],
  currentUserId: string,
): ReactionSummary[] {
  const byEmoji = new Map<
    string,
    {
      reactedByMe: boolean;
      users: { id: string; firstName: string; lastName: string }[];
    }
  >();
  for (const row of rows) {
    let bucket = byEmoji.get(row.emoji);
    if (!bucket) {
      bucket = { reactedByMe: false, users: [] };
      byEmoji.set(row.emoji, bucket);
    }
    if (row.userId === currentUserId) bucket.reactedByMe = true;
    bucket.users.push({
      id: row.user.id,
      firstName: row.user.firstName,
      lastName: row.user.lastName,
    });
  }

  const order = new Map<string, number>(
    ALLOWED_REACTION_EMOJIS.map((emoji, idx) => [emoji, idx]),
  );
  return [...byEmoji.entries()]
    .sort(([a], [b]) => (order.get(a) ?? 999) - (order.get(b) ?? 999))
    .map(([emoji, data]) => ({
      emoji,
      count: data.users.length,
      reactedByMe: data.reactedByMe,
      users: data.users,
    }));
}

const MENTION_TOKEN_RE = /@\[([^\]\n]{1,120})\]\(([0-9a-fA-F-]{36})\)/g;

/** Extracts unique mentioned user UUIDs from `@[Full Name](uuid)` markup. */
export function extractMentionIds(body: string): string[] {
  const ids = new Set<string>();
  for (const match of body.matchAll(MENTION_TOKEN_RE)) {
    ids.add(match[2]);
  }
  return [...ids];
}

/** Converts `@[Full Name](uuid)` mention markup into plain `@Full Name` and trims for notification snippets. */
export function formatCommentSnippet(body: string, maxLength = 150): string {
  const readable = body
    .replace(MENTION_TOKEN_RE, "@$1")
    .replace(/\s+/g, " ")
    .trim();
  if (readable.length <= maxLength) return readable;
  return `${readable.slice(0, maxLength - 1)}…`;
}
