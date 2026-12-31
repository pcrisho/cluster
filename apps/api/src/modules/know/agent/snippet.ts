const AROUND = 120;

/** The text around the first match, on one line; the start of the text when only the title matched. */
export function snippet(text: string, query: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const at = Math.max(0, flat.toLowerCase().indexOf(query.toLowerCase()));
  const from = Math.max(0, at - AROUND);
  const to = at + query.length + AROUND;
  return `${from > 0 ? "…" : ""}${flat.slice(from, to)}${to < flat.length ? "…" : ""}`;
}
