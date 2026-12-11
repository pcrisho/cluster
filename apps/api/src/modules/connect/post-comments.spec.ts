import { UserRole } from "@prisma/client"
import {
  canDeletePostComment,
  canEditPostComment,
  selectPostCommentRecipients,
} from "./post-comments"

describe("connect post-comments domain rules", () => {
  it("enforces edit (author only) and delete (author or ADMIN) permissions", () => {
    expect(canEditPostComment("u1", "u1")).toBe(true)
    expect(canEditPostComment("u2", "u1")).toBe(false)

    expect(canDeletePostComment({ id: "u1", role: UserRole.COLLABORATOR }, "u1")).toBe(true)
    expect(canDeletePostComment({ id: "u2", role: UserRole.COLLABORATOR }, "u1")).toBe(false)
    expect(canDeletePostComment({ id: "u2", role: UserRole.MANAGER }, "u1")).toBe(false)
    expect(canDeletePostComment({ id: "u2", role: UserRole.ADMIN }, "u1")).toBe(true)
  })

  it("deduplicates notification recipients with priority mentioned > replied > created", () => {
    const readable = new Set(["actor", "postAuthor", "rootAuthor", "replier", "mentioned"])

    expect(
      selectPostCommentRecipients({
        actorId: "actor",
        kind: "reply",
        mentionedUserIds: ["actor", "rootAuthor", "mentioned", "outsider"],
        threadParticipantIds: ["rootAuthor", "replier", "postAuthor"],
        postAuthorId: "postAuthor",
        readableUserIds: readable,
      }),
    ).toEqual({
      mentioned: ["rootAuthor", "mentioned"],
      replied: ["replier", "postAuthor"],
      created: [],
    })

    expect(
      selectPostCommentRecipients({
        actorId: "actor",
        kind: "reply",
        mentionedUserIds: [],
        threadParticipantIds: ["rootAuthor"],
        postAuthorId: "postAuthor",
        readableUserIds: readable,
      }),
    ).toEqual({
      mentioned: [],
      replied: ["rootAuthor"],
      created: ["postAuthor"],
    })
  })
})
