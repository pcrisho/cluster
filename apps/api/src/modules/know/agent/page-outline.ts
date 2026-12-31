export interface OutlinePage {
  id: string;
  title: string;
  parentId: string | null;
  status: string;
  kind?: string;
}

/** The page tree as an indented list, in order, up to `max` pages. A page whose parent is not in the list hangs from the root. */
export function pageOutline(pages: OutlinePage[], max: number) {
  const ids = new Set(pages.map((p) => p.id));
  const children = new Map<string | null, OutlinePage[]>();
  for (const page of pages) {
    const parent =
      page.parentId && ids.has(page.parentId) ? page.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), page]);
  }
  const lines: string[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const page of children.get(parent) ?? []) {
      if (lines.length >= max) return;
      const notes = [
        ...(page.status === "PUBLISHED" ? [] : [page.status.toLowerCase()]),
        ...(page.kind === "WHITEBOARD" ? ["whiteboard"] : []),
      ];
      lines.push(
        `${"  ".repeat(depth)}- ${page.title.trim() || "(untitled)"} [${page.id}]${notes.length ? ` (${notes.join(", ")})` : ""}`,
      );
      walk(page.id, depth + 1);
    }
  };
  walk(null, 0);
  return { text: lines.join("\n"), omitted: pages.length - lines.length };
}
