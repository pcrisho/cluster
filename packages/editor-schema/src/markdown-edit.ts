import { getSchema } from "@tiptap/core";
import { Node as ProseMirrorNode, type Schema } from "@tiptap/pm/model";

import { EMPTY_DOC } from "./empty-doc";
import { schemaExtensions } from "./extensions";
import {
  docToMarkdown,
  markdownToBlocks,
  plainText,
  type Node,
} from "./markdown";

/**
 * Edits a document written as Markdown by someone who only saw its Markdown (an AI agent). Only the
 * top-level blocks an edit touches are rewritten; the others stay the very same nodes. An edit that
 * would drop something Markdown cannot carry is refused.
 */
export class MarkdownEditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MarkdownEditError";
  }
}

export interface MarkdownEdit {
  doc: Node;
  /** Kinds of content in the new Markdown the editor does not accept: left out. */
  dropped: string[];
}

const blocksOf = (doc: unknown): Node[] => (doc as Node | null)?.content ?? [];

const isBlank = (node: Node) =>
  node.type === "paragraph" && !(node.content?.length ?? 0);

const asDoc = (content: Node[]): Node =>
  content.length > 0
    ? { type: "doc", content }
    : (JSON.parse(JSON.stringify(EMPTY_DOC)) as Node);

/** Adds blocks at the end. */
export function appendMarkdown(doc: unknown, markdown: string): MarkdownEdit {
  const { content, dropped } = markdownToBlocks(markdown);
  const before = [...blocksOf(doc)];
  // The empty line people leave at the end would end up in the middle.
  while (before.length > 0 && isBlank(before[before.length - 1])) before.pop();
  return { doc: asDoc([...before, ...content]), dropped };
}

/**
 * Replaces what is under a heading, up to the next one of its level or higher; the heading stays.
 * `path` ends with that heading and may start with the ones above it, to tell two equal ones apart.
 */
export function replaceSection(
  doc: unknown,
  path: string[],
  markdown: string,
): MarkdownEdit {
  const blocks = blocksOf(doc);
  const { start, end, level } = findSection(blocks, path);
  assertLossless(blocks.slice(start + 1, end), "This section");
  const { content, dropped } = markdownToBlocks(markdown);
  // The heading is not part of what is replaced, but it is natural to send it again.
  if (
    content[0]?.type === "heading" &&
    content[0].attrs?.level === level &&
    sameText(plainText(content[0]), plainText(blocks[start]))
  )
    content.shift();
  return {
    doc: asDoc([
      ...blocks.slice(0, start + 1),
      ...content,
      ...blocks.slice(end),
    ]),
    dropped,
  };
}

/**
 * Replaces exact pieces of the Markdown, each found exactly once, in order. `shown` is the document as
 * the author of the edit read it, when it differs from `doc` in text only (a hidden page's title):
 * it has the same blocks.
 */
export function editMarkdown(
  doc: unknown,
  edits: { find: string; replace: string }[],
  shown: unknown = doc,
): MarkdownEdit {
  const blocks = [...blocksOf(doc)];
  const visible = [...blocksOf(shown)];
  const dropped = new Set<string>();
  const known = new WeakMap<Node, string>();
  for (const { find, replace } of edits) {
    const { text, spans } = render(visible, known);
    const at = text.indexOf(find);
    if (!find.trim() || at < 0)
      throw new MarkdownEditError(
        `Text not found: ${quote(find)}. Copy it exactly as it reads in the page's Markdown.`,
      );
    if (text.indexOf(find, at + 1) >= 0)
      throw new MarkdownEditError(
        `Text found more than once: ${quote(find)}. Include more of what surrounds it.`,
      );
    const until = at + find.length;
    // A blank block has no text of its own, so it is only touched when it is between two that are.
    const touched = spans.filter((s) => s.start < until && at < s.next);
    const first = touched[0];
    const last = touched[touched.length - 1];
    const range = [first.index, last.index + 1] as const;
    assertLossless(blocks.slice(...range), "The text to replace");
    const source =
      text.slice(first.start, at) +
      replace +
      text.slice(until, Math.max(last.end, until));
    const next = markdownToBlocks(source);
    next.dropped.forEach((d) => dropped.add(d));
    blocks.splice(range[0], range[1] - range[0], ...next.content);
    visible.splice(range[0], range[1] - range[0], ...next.content);
  }
  return { doc: asDoc(blocks), dropped: [...dropped] };
}

/**
 * The Markdown of the blocks, and where each one is in it. Same text as `docToMarkdown`. `known` keeps
 * what each block gave, so a second edit only converts the blocks the first one wrote.
 */
function render(blocks: Node[], known: WeakMap<Node, string>) {
  let text = "";
  const spans: { index: number; start: number; end: number; next: number }[] =
    [];
  blocks.forEach((block, index) => {
    const md =
      known.get(block) ??
      docToMarkdown({ content: [block] }).markdown.replace(/\n$/, "");
    known.set(block, md);
    if (!md) return;
    if (text) {
      text += "\n\n";
      spans[spans.length - 1].next = text.length;
    }
    const start = text.length;
    text += md;
    spans.push({ index, start, end: text.length, next: text.length + 1 });
  });
  return { text: text ? `${text}\n` : "", spans };
}

function findSection(blocks: Node[], path: string[]) {
  const above: { level: number; text: string }[] = [];
  const found: { start: number; level: number }[] = [];
  blocks.forEach((block, start) => {
    if (block.type !== "heading") return;
    const level = Number(block.attrs?.level ?? 1);
    while (above.length > 0 && above[above.length - 1].level >= level)
      above.pop();
    above.push({ level, text: plainText(block) });
    const tail = above.slice(-path.length);
    if (
      tail.length === path.length &&
      tail.every((h, i) => sameText(h.text, path[i]))
    )
      found.push({ start, level });
  });
  const name = quote(path.join(" > "));
  if (found.length === 0)
    throw new MarkdownEditError(
      `There is no heading ${name}. Send the text of a heading of the page, without the # signs.`,
    );
  if (found.length > 1)
    throw new MarkdownEditError(
      `There is more than one heading ${name}. Send the headings above it too, outermost first, or use edits.`,
    );
  const [{ start, level }] = found;
  const rest = blocks.findIndex(
    (b, i) =>
      i > start && b.type === "heading" && Number(b.attrs?.level ?? 1) <= level,
  );
  return { start, level, end: rest < 0 ? blocks.length : rest };
}

const sameText = (a: string, b: string) =>
  a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

const quote = (text: string) =>
  `"${text.length > 80 ? `${text.slice(0, 80)}…` : text}"`;

/** Refuses blocks that do not survive a trip through Markdown: rewriting them would lose something unseen. */
function assertLossless(blocks: Node[], what: string): void {
  const { markdown, lost } = docToMarkdown({ content: blocks });
  const kinds =
    lost.length > 0 || sameBlocks(blocks, markdownToBlocks(markdown).content)
      ? lost
      : ["formatting that Markdown does not keep"];
  if (kinds.length > 0)
    throw new MarkdownEditError(
      `${what} has content that would be lost: ${kinds.join(", ")}. Edit around it, or ask a person to change it in the editor.`,
    );
}

let schema: Schema | undefined;

/** Equal but for what nobody would miss: empty paragraphs and spaces at the ends of a line. */
function sameBlocks(a: Node[], b: Node[]): boolean {
  schema ??= getSchema(schemaExtensions);
  // Through the schema, so attributes left out and written with their default are the same.
  const plain = (content: Node[]) =>
    JSON.stringify(
      normalize(
        ProseMirrorNode.fromJSON(schema!, asDoc(content)).toJSON() as Node,
      ),
    );
  return plain(a) === plain(b);
}

function normalize(node: Node): unknown {
  const content = (node.content ?? []).filter((child) => !isBlank(child));
  const inline = node.type === "paragraph" || node.type === "heading";
  const last = content.length - 1;
  return {
    type: node.type,
    attrs: node.attrs,
    marks: node.marks?.map((m) => [
      m.type,
      // Its other attributes only say how to open it, and are set again on every import.
      m.type === "link" ? m.attrs?.href : m.attrs,
    ]),
    text: node.text,
    content: content.map((child, i) => {
      if (!inline || child.type !== "text") return normalize(child);
      let text = child.text ?? "";
      if (i === 0) text = text.trimStart();
      if (i === last) text = text.trimEnd();
      return normalize({ ...child, text });
    }),
  };
}
