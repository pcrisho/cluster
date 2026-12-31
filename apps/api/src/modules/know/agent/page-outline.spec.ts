import { pageOutline } from "./page-outline";

const page = (id: string, parentId: string | null, over = {}) => ({
  id,
  parentId,
  title: id.toUpperCase(),
  status: "PUBLISHED",
  ...over,
});

describe("pageOutline", () => {
  it("nests pages in order and marks what is not a published document", () => {
    const pages = [
      page("a", null),
      page("b", "a", { status: "DRAFT" }),
      page("c", "b", { title: " ", kind: "WHITEBOARD" }),
      page("d", null),
    ];
    expect(pageOutline(pages, 10)).toEqual({
      text: "- A [a]\n  - B [b] (draft)\n    - (untitled) [c] (whiteboard)\n- D [d]",
      omitted: 0,
    });
  });

  it("hangs a page from the root when its parent is not visible", () => {
    expect(pageOutline([page("x", "hidden")], 10).text).toBe("- X [x]");
  });

  it("says how many it left out", () => {
    expect(
      pageOutline([page("a", null), page("b", "a"), page("c", null)], 2),
    ).toEqual({ text: "- A [a]\n  - B [b]", omitted: 1 });
  });
});
