/** Page IDs referenced by `pageMention` nodes inside a document. */
export function collectPageMentionIds(doc: unknown): Set<string> {
  const ids = new Set<string>();
  const walk = (node: unknown): void => {
    if (typeof node !== "object" || node === null) return;
    const { type, attrs, content } = node as {
      type?: unknown;
      attrs?: { id?: unknown };
      content?: unknown;
    };
    if (
      type === "pageMention" &&
      typeof attrs?.id === "string" &&
      attrs.id.trim().length > 0
    ) {
      ids.add(attrs.id.trim());
    }
    if (Array.isArray(content)) content.forEach(walk);
  };
  walk(doc);
  return ids;
}
