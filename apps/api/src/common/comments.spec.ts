import {
  ALLOWED_REACTION_EMOJIS,
  extractMentionIds,
  formatCommentSnippet,
  groupReactions,
  isAllowedReactionEmoji,
} from "./comments";

describe("common comment helpers", () => {
  it("validates curated reaction emojis", () => {
    for (const emoji of ALLOWED_REACTION_EMOJIS) {
      expect(isAllowedReactionEmoji(emoji)).toBe(true);
    }
    expect(isAllowedReactionEmoji("🔥")).toBe(false);
    expect(isAllowedReactionEmoji("like")).toBe(false);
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
      ],
      "u1",
    );
    expect(grouped.map((r) => [r.emoji, r.count, r.reactedByMe])).toEqual([
      ["👍", 1, true],
      ["✅", 1, false],
    ]);
  });

  it("extracts unique mention IDs and formats clean notification snippets", () => {
    const u1 = "b9e94269-f67c-490e-bc5d-e4583656ad84";
    const u2 = "11111111-1111-4111-8111-111111111111";
    const body = `@[Ana Torres](${u1}) revisa esto\ncon @[Elena Ruiz](${u2}) y @[Ana Torres](${u1})`;

    expect(extractMentionIds(body)).toEqual([u1, u2]);
    expect(formatCommentSnippet(body)).toBe(
      "@Ana Torres revisa esto con @Elena Ruiz y @Ana Torres",
    );
  });
});
