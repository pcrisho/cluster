import { docToMarkdown, markdownToBlocks, type Node } from "./markdown";
import {
  appendMarkdown,
  editMarkdown,
  MarkdownEditError,
  replaceSection,
} from "./markdown-edit";
import { assertValidDoc } from "./validate";

const ORG = "organizations/org-1/pages/p1/a.png";
const p = (text?: string, marks?: Node["marks"]): Node => ({
  type: "paragraph",
  ...(text
    ? { content: [{ type: "text", text, ...(marks && { marks }) }] }
    : {}),
});
const h = (level: number, text: string): Node => ({
  type: "heading",
  attrs: { level },
  content: [{ type: "text", text }],
});
const doc = (...content: Node[]): Node => ({ type: "doc", content });
const image: Node = { type: "image", attrs: { src: ORG, alt: null } };
const embed: Node = {
  type: "embed",
  attrs: {
    provider: "youtube",
    url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  },
};
const md = (d: Node) => docToMarkdown(d).markdown;
const same = (a: Node, i: number, b: Node, j = i) =>
  expect(b.content![j]).toBe(a.content![i]);

const page = doc(
  h(1, "Policy"),
  p("Intro"),
  image,
  h(2, "Days"),
  p("Two days"),
  h(3, "Detail"),
  p("More"),
  h(2, "Contact"),
  embed,
  p("Ask HR"),
);

describe("appendMarkdown", () => {
  it("adds at the end and leaves the rest as it was", () => {
    const { doc: next, dropped } = appendMarkdown(page, "# New\n\n- a\n- b");
    page.content!.forEach((_, i) => same(page, i, next));
    expect(next.content!.slice(-2).map((n) => n.type)).toEqual([
      "heading",
      "bulletList",
    ]);
    expect(dropped).toEqual([]);
    expect(() => assertValidDoc(next, { orgId: "org-1" })).not.toThrow();
  });
  it("starts an empty page and closes the blank line at the end", () => {
    expect(md(appendMarkdown(doc(p()), "Hi").doc)).toBe("Hi\n");
    expect(md(appendMarkdown(null, "Hi").doc)).toBe("Hi\n");
    expect(appendMarkdown(doc(p("a"), p(), p()), "b").doc.content).toHaveLength(
      2,
    );
    expect(appendMarkdown(null, "").doc.content).toHaveLength(1);
  });
  it("reports what it left out", () => {
    expect(
      appendMarkdown(null, "![x](http://a.com/a.png)").dropped,
    ).toHaveLength(1);
  });
});

describe("replaceSection", () => {
  it("replaces up to the next heading of its level and keeps everything else", () => {
    const { doc: next } = replaceSection(page, ["Days"], "Three days");
    expect(md(next)).toContain("## Days\n\nThree days\n\n## Contact");
    expect(md(next)).not.toContain("Detail");
    [0, 1, 2, 3].forEach((i) => same(page, i, next));
    same(page, 8, next, 6);
  });
  it("does not repeat the heading when it is sent again", () => {
    const { doc: next } = replaceSection(page, ["Days"], "## Days\n\nThree");
    expect(md(next).match(/## Days/g)).toHaveLength(1);
  });
  it("replaces an inner section only, and the last one", () => {
    expect(md(replaceSection(page, ["Detail"], "x").doc)).toContain(
      "Two days\n\n### Detail\n\nx\n\n## Contact",
    );
    const plain = doc(h(2, "End"), p("a"));
    expect(md(replaceSection(plain, ["End"], "b").doc)).toBe("## End\n\nb\n");
    expect(md(replaceSection(plain, ["End"], "").doc)).toBe("## End\n");
  });
  it("asks for the path when two headings are equal", () => {
    const twice = doc(
      h(1, "A"),
      h(2, "Notes"),
      p("1"),
      h(1, "B"),
      h(2, "Notes"),
      p("2"),
    );
    expect(() => replaceSection(twice, ["Notes"], "x")).toThrow(
      "more than one",
    );
    expect(md(replaceSection(twice, ["B", "Notes"], "x").doc)).toContain(
      "1\n\n# B\n\n## Notes\n\nx",
    );
    expect(() => replaceSection(twice, ["C", "Notes"], "x")).toThrow(
      "no heading",
    );
  });
  it("refuses a section with something Markdown cannot carry, and says what", () => {
    expect(() => replaceSection(page, ["Policy"], "x")).toThrow(
      "images stored in Cluster",
    );
    expect(() => replaceSection(page, ["Contact"], "x")).toThrow("embed");
  });
});

describe("editMarkdown", () => {
  const edit = (d: Node, find: string, replace: string) =>
    editMarkdown(d, [{ find, replace }]).doc;

  it("changes one block and leaves the others the same", () => {
    const next = edit(page, "Two days", "**Three** days");
    expect(md(next)).toContain("**Three** days");
    page.content!.forEach((_, i) => i !== 4 && same(page, i, next));
  });
  it("keeps the marks around the change", () => {
    const d = doc({
      type: "paragraph",
      content: [
        { type: "text", text: "Go " },
        { type: "text", text: "now", marks: [{ type: "bold" }] },
        { type: "text", text: " to the office" },
      ],
    });
    expect(md(edit(d, "office", "park"))).toBe("Go **now** to the park\n");
  });
  it("spans blocks, joins, splits and deletes them", () => {
    const d = doc(p("a one"), p(), p("b two"), p("c three"));
    expect(md(edit(d, "one\n\nb", "one b"))).toBe("a one b two\n\nc three\n");
    expect(md(edit(d, "a one", "a\n\none"))).toBe(
      "a\n\none\n\nb two\n\nc three\n",
    );
    expect(md(edit(d, "\n\nb two", ""))).toBe("a one\n\nc three\n");
    expect(md(edit(d, "b two\n\n", ""))).toBe("a one\n\nc three\n");
    expect(md(edit(d, "b two", ""))).toBe("a one\n\nc three\n");
    expect(edit(doc(p("a")), "a", "")).toEqual(doc(p()));
  });
  it("applies several in order", () => {
    const { doc: next } = editMarkdown(doc(p("a"), p("b")), [
      { find: "a", replace: "c" },
      { find: "c\n\nb", replace: "d" },
    ]);
    expect(md(next)).toBe("d\n");
  });
  it("refuses text that is missing or repeated", () => {
    const d = doc(p("same"), p("same"), p("aaa"));
    expect(() => edit(d, "other", "x")).toThrow("not found");
    expect(() => edit(d, "same", "x")).toThrow("more than once");
    expect(() => edit(d, "aa", "x")).toThrow("more than once");
    expect(() => edit(d, "", "x")).toThrow("not found");
    expect(() => edit(d, "\n\n", "x")).toThrow("not found");
  });
  it.each<[string, Node, string]>([
    ["underline", p("Two words", [{ type: "underline" }]), "underline"],
    [
      "a mention",
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Two " },
          { type: "pageMention", attrs: { id: "x", label: "L" } },
        ],
      },
      "page mentions",
    ],
    [
      "a toggle",
      {
        type: "details",
        content: [
          { type: "detailsSummary", content: [{ type: "text", text: "Two" }] },
          { type: "detailsContent", content: [p("x")] },
        ],
      },
      "toggles",
    ],
    [
      "an image with a width",
      { type: "image", attrs: { src: "https://a.com/Two.png", width: 50 } },
      "Markdown does not keep",
    ],
    [
      "merged cells",
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              {
                type: "tableHeader",
                attrs: { colspan: 2 },
                content: [p("Two")],
              },
            ],
          },
        ],
      },
      "Markdown does not keep",
    ],
  ])("refuses to rewrite %s", (_, block, reason) => {
    expect(() => edit(doc(p("a"), block), "Two", "3")).toThrow(reason);
    // …but the block next to it can change.
    const d = doc(p("near"), block);
    same(d, 1, edit(d, "near", "far"));
  });
  it("refuses to jump over an image, which has no text", () => {
    const d = doc(p("a"), image, p("b"));
    expect(() => edit(d, "a\n\nb", "c")).toThrow("images stored in Cluster");
    same(d, 1, edit(d, "a", "c"));
  });
  it("does not refuse over spaces at the end or empty lines", () => {
    expect(md(edit(doc(p("one two  ")), "one", "1"))).toBe("1 two\n");
    const quoteBlock: Node = {
      type: "blockquote",
      content: [p("a"), p(), p("b")],
    };
    expect(md(edit(doc(quoteBlock), "b", "c"))).toBe("> a\n>\n> c\n");
  });
  it("searches what the reader saw, not what is hidden from them", () => {
    const mention = (label: string): Node => ({
      type: "paragraph",
      content: [{ type: "pageMention", attrs: { id: "x", label } }],
    });
    const real = doc(mention("Layoffs"), p("near"));
    const shown = doc(mention("(page without access)"), p("near"));
    expect(() =>
      editMarkdown(real, [{ find: "Layoffs", replace: "x" }], shown),
    ).toThrow("not found");
    const next = editMarkdown(
      real,
      [{ find: "near", replace: "far" }],
      shown,
    ).doc;
    same(real, 0, next);
  });
  it("round-trips every kind of block it can rewrite", () => {
    const source =
      "# T\n\nSome *it* **bo** ~~st~~ `co` [l](https://a.com/x) a\\_b 1\\. #x\n\n- a\n  - b\n\n1. x\n2. y\n\n- [x] d\n- [ ] e\n\n> q\n\n> [!TIP]\n> tip\n\n```js\nlet a = `1`\n```\n\n---\n\n| a | b |\n| --- | --- |\n| 1 | 2 \\| 3 |\n\n![alt](https://a.com/i.png)";
    const d = doc(...markdownToBlocks(source).content);
    // Touches every block: refused if any of them did not survive.
    const whole = md(d).trimEnd();
    expect(md(edit(d, whole, whole))).toBe(md(d));
  });
  it("throws its own error", () => {
    expect(() => edit(page, "nope", "x")).toThrow(MarkdownEditError);
  });
});
