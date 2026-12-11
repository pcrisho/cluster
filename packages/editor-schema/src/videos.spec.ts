import { collectVideoKeys, countVideos } from "./videos";

describe("collectVideoKeys / countVideos", () => {
  const v = (key: string) => ({ type: "video", attrs: { key } });
  const doc = {
    type: "doc",
    content: [
      v("organizations/o/grow/c/a.mp4"),
      { type: "blockquote", content: [v("organizations/o/grow/c/b.webm")] },
      v("organizations/o/grow/c/a.mp4"),
      v(""),
      { type: "image", attrs: { src: "organizations/o/uploads/i.png" } },
    ],
  };

  it("collects the distinct keys of nested video blocks", () => {
    expect([...collectVideoKeys(doc)]).toEqual([
      "organizations/o/grow/c/a.mp4",
      "organizations/o/grow/c/b.webm",
    ]);
  });

  it("counts every block, repeated or keyless", () => {
    expect(countVideos(doc)).toBe(4);
    expect(countVideos(null)).toBe(0);
  });
});
