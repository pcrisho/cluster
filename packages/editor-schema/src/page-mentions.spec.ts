import { collectPageMentionIds } from "./page-mentions";

describe("collectPageMentionIds", () => {
  it("returns unique page IDs nested anywhere in the doc", () => {
    const doc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "See " },
            { type: "pageMention", attrs: { id: "page-1", label: "Intro" } },
            { type: "text", text: " and " },
            { type: "pageMention", attrs: { id: "page-1", label: "Intro" } },
          ],
        },
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  content: [
                    {
                      type: "pageMention",
                      attrs: { id: "page-2", label: "Guide" },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    expect([...collectPageMentionIds(doc)]).toEqual(["page-1", "page-2"]);
  });

  it("ignores empty, missing or non-string IDs", () => {
    const doc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "pageMention", attrs: { id: null } },
            { type: "pageMention", attrs: { id: "   " } },
            { type: "pageMention", attrs: { id: 123 } },
          ],
        },
      ],
    };

    expect([...collectPageMentionIds(doc)]).toEqual([]);
  });
});
