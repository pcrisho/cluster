/** Every `video` node of a document, in order (a node with no key still counts). */
function videoNodes(doc: unknown): { key?: unknown }[] {
  const found: { key?: unknown }[] = [];
  const walk = (node: unknown): void => {
    if (typeof node !== "object" || node === null) return;
    const { type, attrs, content } = node as {
      type?: unknown;
      attrs?: { key?: unknown };
      content?: unknown;
    };
    if (type === "video") found.push(attrs ?? {});
    if (Array.isArray(content)) content.forEach(walk);
  };
  walk(doc);
  return found;
}

/** Storage keys of the uploaded videos in a document. */
export function collectVideoKeys(doc: unknown): Set<string> {
  return new Set(
    videoNodes(doc)
      .map((attrs) => attrs.key)
      .filter((key): key is string => typeof key === "string" && key !== ""),
  );
}

/** How many video blocks a document holds. */
export const countVideos = (doc: unknown): number => videoNodes(doc).length;
