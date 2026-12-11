import { AccessRole } from "@prisma/client";
import {
  ALLOWED_REACTION_EMOJIS,
  canDeleteComment,
  canEditComment,
  canResolveThread,
  formatCommentSnippet,
  groupReactions,
  isAllowedReactionEmoji,
  selectNotificationRecipients,
} from "./page-comments";

describe("page-comments domain rules", () => {
  it("validates curated reaction emojis", () => {
    for (const emoji of ALLOWED_REACTION_EMOJIS) {
      expect(isAllowedReactionEmoji(emoji)).toBe(true);
    }
    expect(isAllowedReactionEmoji("💩")).toBe(false);
    expect(isAllowedReactionEmoji("like")).toBe(false);
  });

  it("enforces resolve permissions (thread author, EDITOR, MANAGER)", () => {
    expect(canResolveThread(null, true)).toBe(false);
    expect(canResolveThread(AccessRole.VIEWER, true)).toBe(true);
    expect(canResolveThread(AccessRole.VIEWER, false)).toBe(false);
    expect(canResolveThread(AccessRole.EDITOR, false)).toBe(true);
    expect(canResolveThread(AccessRole.MANAGER, false)).toBe(true);
  });

  it("enforces delete permissions (author or MANAGER only)", () => {
    expect(canDeleteComment(null, true)).toBe(false);
    expect(canDeleteComment(AccessRole.VIEWER, true)).toBe(true);
    expect(canDeleteComment(AccessRole.VIEWER, false)).toBe(false);
    expect(canDeleteComment(AccessRole.EDITOR, true)).toBe(true);
    expect(canDeleteComment(AccessRole.EDITOR, false)).toBe(false);
    expect(canDeleteComment(AccessRole.MANAGER, false)).toBe(true);
  });

  it("enforces edit permissions (author only)", () => {
    expect(canEditComment(true)).toBe(true);
    expect(canEditComment(false)).toBe(false);
  });

  it("groups reactions in curated order and marks reactedByMe", () => {
    const grouped = groupReactions(
      [
        {
          emoji: "✅",
          userId: "u2",
          user: { id: "u2", firstName: "Ana", lastName: "G" },
        },
        {
          emoji: "👍",
          userId: "u1",
          user: { id: "u1", firstName: "Leo", lastName: "P" },
        },
        {
          emoji: "👍",
          userId: "u2",
          user: { id: "u2", firstName: "Ana", lastName: "G" },
        },
      ],
      "u1",
    );
    expect(grouped).toEqual([
      {
        emoji: "👍",
        count: 2,
        reactedByMe: true,
        users: [
          { id: "u1", firstName: "Leo", lastName: "P" },
          { id: "u2", firstName: "Ana", lastName: "G" },
        ],
      },
      {
        emoji: "✅",
        count: 1,
        reactedByMe: false,
        users: [{ id: "u2", firstName: "Ana", lastName: "G" }],
      },
    ]);
  });

  it("deduplicates notification recipients with priority mentioned > replied > created and checks readability", () => {
    const readable = new Set([
      "actor",
      "pageAuthor",
      "participant",
      "mentionedOnly",
    ]);

    expect(
      selectNotificationRecipients({
        actorId: "actor",
        kind: "thread",
        mentionedUserIds: [
          "actor",
          "pageAuthor",
          "mentionedOnly",
          "unreadable",
        ],
        pageAuthorId: "pageAuthor",
        readableUserIds: readable,
      }),
    ).toEqual({
      mentioned: ["pageAuthor", "mentionedOnly"],
      replied: [],
      created: [],
    });

    expect(
      selectNotificationRecipients({
        actorId: "actor",
        kind: "thread",
        mentionedUserIds: [],
        pageAuthorId: "pageAuthor",
        readableUserIds: readable,
      }),
    ).toEqual({
      mentioned: [],
      replied: [],
      created: ["pageAuthor"],
    });

    expect(
      selectNotificationRecipients({
        actorId: "actor",
        kind: "reply",
        mentionedUserIds: ["participant", "mentionedOnly"],
        threadParticipantIds: [
          "actor",
          "participant",
          "pageAuthor",
          "unreadable",
        ],
        pageAuthorId: "pageAuthor",
        readableUserIds: readable,
      }),
    ).toEqual({
      mentioned: ["participant", "mentionedOnly"],
      replied: ["pageAuthor"],
      created: [],
    });
  });

  it("formats comment notification snippets replacing @[Name](uuid) with @Name", () => {
    const u1 = "b9e94269-f67c-490e-bc5d-e4583656ad84";
    const u2 = "11111111-1111-4111-8111-111111111111";
    expect(
      formatCommentSnippet(
        `@[Ana Torres](${u1}) hola\ncon copia a @[Elena Ruiz](${u2})`,
      ),
    ).toBe("@Ana Torres hola con copia a @Elena Ruiz");

    const long = `@[Ana Torres](${u1}) ${"a".repeat(200)}`;
    const trimmed = formatCommentSnippet(long, 30);
    expect(trimmed.length).toBe(30);
    expect(trimmed.startsWith("@Ana Torres ")).toBe(true);
    expect(trimmed.endsWith("…")).toBe(true);
  });
});
