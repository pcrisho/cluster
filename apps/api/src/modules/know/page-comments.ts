import { AccessRole } from "@prisma/client";
import { roleAtLeast } from "../org/access-role";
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
} from "../../common/comments";

export const MAX_COMMENT_BODY_LENGTH = 4000;
export const MAX_ANCHOR_QUOTE_LENGTH = 1000;
export const MAX_ANCHOR_CONTEXT_LENGTH = 80;

/** Thread author, page EDITORs and space MANAGERs/ADMINs may resolve or reopen a thread. */
export function canResolveThread(
  role: AccessRole | null,
  isThreadAuthor: boolean,
): boolean {
  if (role === null) return false;
  return isThreadAuthor || roleAtLeast(role, AccessRole.EDITOR);
}

/** Only the comment author or a space MANAGER/ADMIN may delete a comment (or root thread). */
export function canDeleteComment(
  role: AccessRole | null,
  isAuthor: boolean,
): boolean {
  if (role === null) return false;
  return isAuthor || role === AccessRole.MANAGER;
}

/** Only the original author may edit a comment body. */
export function canEditComment(isAuthor: boolean): boolean {
  return isAuthor;
}

export interface NotificationRecipientsInput {
  actorId: string;
  kind: "thread" | "reply";
  mentionedUserIds: readonly string[];
  threadParticipantIds?: readonly string[];
  pageAuthorId?: string | null;
  readableUserIds: ReadonlySet<string>;
}

export interface NotificationRecipients {
  mentioned: string[];
  replied: string[];
  created: string[];
}

/**
 * Deduplicates notification targets with priority `mentioned > replied > created`,
 * always excluding the actor and anyone without READ access to the page.
 */
export function selectNotificationRecipients(
  input: NotificationRecipientsInput,
): NotificationRecipients {
  const seen = new Set<string>([input.actorId]);
  const take = (ids: readonly string[]): string[] => {
    const out: string[] = [];
    for (const id of ids) {
      if (seen.has(id) || !input.readableUserIds.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  };

  const mentioned = take(input.mentionedUserIds);
  const replied =
    input.kind === "reply" ? take(input.threadParticipantIds ?? []) : [];
  const created =
    input.kind === "thread" && input.pageAuthorId
      ? take([input.pageAuthorId])
      : [];

  return { mentioned, replied, created };
}
