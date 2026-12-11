import { extractText } from "./text";

const p = (...content: object[]) => ({ type: "paragraph", content });
const t = (text: string) => ({ type: "text", text });

describe("extractText", () => {
  it("joins marked text inside a paragraph without splitting words", () => {
    expect(extractText({ type: "doc", content: [p(t("hel"), t("lo"))] })).toBe(
      "hello",
    );
  });
  it("separates blocks, including nested lists", () => {
    const list = {
      type: "bulletList",
      content: [
        { type: "listItem", content: [p(t("one"))] },
        { type: "listItem", content: [p(t("two"))] },
      ],
    };
    expect(extractText({ type: "doc", content: [p(t("intro")), list] })).toBe(
      "intro one two",
    );
  });
  it("indexes page mentions by label and tolerates junk", () => {
    expect(
      extractText({
        type: "doc",
        content: [
          p(t("see "), { type: "pageMention", attrs: { label: "Policy" } }),
        ],
      }),
    ).toBe("see Policy");
    expect(extractText(null)).toBe("");
    expect(extractText({ type: "doc" })).toBe("");
    expect(extractText("nope")).toBe("");
  });
  it("reads deeply nested blocks: task items and quotes inside lists", () => {
    const doc = {
      type: "doc",
      content: [
        {
          type: "taskList",
          content: [
            {
              type: "taskItem",
              attrs: { checked: true },
              content: [p(t("Sign"))],
            },
            {
              type: "taskItem",
              attrs: { checked: false },
              content: [
                p(t("Send")),
                { type: "blockquote", content: [p(t("to HR"))] },
              ],
            },
          ],
        },
      ],
    };
    expect(extractText(doc)).toBe("Sign Send to HR");
  });
  it("indexes callouts and collapsible details", () => {
    const doc = {
      type: "doc",
      content: [
        {
          type: "callout",
          attrs: { tone: "info" },
          content: [p(t("Heads up"))],
        },
        {
          type: "details",
          content: [
            { type: "detailsSummary", content: [t("Summary")] },
            { type: "detailsContent", content: [p(t("Hidden body"))] },
          ],
        },
      ],
    };
    expect(extractText(doc)).toBe("Heads up Summary Hidden body");
  });

  it("indexes tables and image captions", () => {
    const doc = {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                { type: "tableHeader", content: [p(t("Metric"))] },
                { type: "tableHeader", content: [p(t("Target"))] },
              ],
            },
            {
              type: "tableRow",
              content: [
                { type: "tableCell", content: [p(t("Uptime"))] },
                { type: "tableCell", content: [p(t("99.9%"))] },
              ],
            },
          ],
        },
        {
          type: "image",
          attrs: {
            src: "https://cdn.example.com/a.png",
            caption: "System topology",
          },
        },
      ],
    };
    expect(extractText(doc)).toBe("Metric Target Uptime 99.9% System topology");
  });

  it("keeps hard breaks inline and ignores images and file cards", () => {
    const doc = {
      type: "doc",
      content: [
        p(t("line"), { type: "hardBreak" }, t("two")),
        { type: "image", attrs: { src: "https://cdn.example.com/a.png" } },
        { type: "fileCard", attrs: { name: "a.pdf" } },
      ],
    };
    expect(extractText(doc)).toBe("linetwo");
  });
});

describe("extractText with embeds", () => {
  it("indexes the caption of an embed and nothing else", () => {
    expect(
      extractText({
        type: "doc",
        content: [
          {
            type: "embed",
            attrs: {
              provider: "youtube",
              url: "https://youtu.be/dQw4w9WgXcQ",
              caption: "Onboarding video",
            },
          },
          {
            type: "embed",
            attrs: { provider: "youtube", url: "https://youtu.be/dQw4w9WgXcQ" },
          },
          { type: "paragraph", content: [{ type: "text", text: "After" }] },
        ],
      }),
    ).toBe("Onboarding video After");
  });
});

describe("extractText with whiteboards", () => {
  it("indexes the title of an embedded whiteboard", () => {
    const doc = {
      type: "doc",
      content: [
        p(t("before")),
        { type: "whiteboard", attrs: { title: "Architecture" } },
      ],
    };
    expect(extractText(doc)).toBe("before Architecture");
  });
});
