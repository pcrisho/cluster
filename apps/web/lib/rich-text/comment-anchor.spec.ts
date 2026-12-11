import {
  commentBodyToTiptapDoc,
  extractMentionIds,
  findQuoteOffset,
  parseCommentBody,
  tiptapJsonToCommentBody,
} from "./comment-anchor"

describe("comment-anchor", () => {
  it("finds unique quotes and falls back to case-insensitive match", () => {
    const text = "Always restart the worker after deploying changes."
    expect(findQuoteOffset(text, "restart the worker")).toEqual({
      start: 7,
      end: 25,
    })
    expect(findQuoteOffset(text, "RESTART THE WORKER")).toEqual({
      start: 7,
      end: 25,
    })
  })

  it("disambiguates duplicate occurrences using prefix and suffix context", () => {
    const text =
      "First approve the draft, then review, and finally approve the release."
    const first = findQuoteOffset(text, "approve", "First ", " the draft")
    const second = findQuoteOffset(text, "approve", "finally ", " the release")
    expect(first).toEqual({ start: 6, end: 13 })
    expect(second).toEqual({ start: 50, end: 57 })
  })

  it("returns null when the anchored quote was deleted (orphaned thread)", () => {
    const text = "Completely rewritten paragraph with new instructions."
    expect(
      findQuoteOffset(text, "legacy manual procedure", "old ", " step")
    ).toBeNull()
  })

  it("parses @[Name](uuid) mention tokens safely and extracts unique user IDs", () => {
    const u1 = "11111111-1111-4111-8111-111111111111"
    const u2 = "22222222-2222-4222-8222-222222222222"
    const body = `Hi @[Ana Lopez](${u1}), please sync with @[Leo](${u2}) and @[Ana Lopez](${u1}).`

    expect(parseCommentBody(body)).toEqual([
      { type: "text", value: "Hi " },
      { type: "mention", name: "Ana Lopez", userId: u1 },
      { type: "text", value: ", please sync with " },
      { type: "mention", name: "Leo", userId: u2 },
      { type: "text", value: " and " },
      { type: "mention", name: "Ana Lopez", userId: u1 },
      { type: "text", value: "." },
    ])
    expect(extractMentionIds(body)).toEqual([u1, u2])
  })

  it("round-trips comment bodies with mentions and newlines through Tiptap JSON", () => {
    const u1 = "11111111-1111-4111-8111-111111111111"
    const u2 = "22222222-2222-4222-8222-222222222222"
    const raw = `@[Ana Torres](${u1}) revisa esto\n\nCon copia a @[Elena Ruiz](${u2})`

    const doc = commentBodyToTiptapDoc(raw)
    expect(doc.content).toHaveLength(3)
    expect(doc.content?.[0]?.content?.[0]).toEqual({
      type: "userMention",
      attrs: { id: u1, label: "Ana Torres" },
    })

    expect(tiptapJsonToCommentBody(doc)).toEqual({
      body: raw,
      mentionUserIds: [u1, u2],
    })
  })

  it("serializes Shift+Enter hardBreaks as newlines", () => {
    const u1 = "11111111-1111-4111-8111-111111111111"
    const result = tiptapJsonToCommentBody({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "userMention", attrs: { id: u1, label: "Ana Torres" } },
            { type: "text", text: " hola" },
            { type: "hardBreak" },
            { type: "text", text: "segunda línea" },
          ],
        },
      ],
    })
    expect(result).toEqual({
      body: `@[Ana Torres](${u1}) hola\nsegunda línea`,
      mentionUserIds: [u1],
    })
  })
})
