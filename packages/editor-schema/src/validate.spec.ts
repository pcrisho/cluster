import {
  InvalidDocError,
  assertValidDoc,
  isAllowedImageSrc,
  isAllowedLinkHref,
} from "./validate";

const text = (value: string, marks?: object[]) => ({
  type: "text",
  text: value,
  ...(marks ? { marks } : {}),
});
const paragraph = (...content: object[]) => ({ type: "paragraph", content });
const doc = (...content: object[]) => ({ type: "doc", content });
const link = (href: string) => ({ type: "link", attrs: { href } });
const uuid = "3f2b7c9e-1a4d-4b8e-9c2a-5d6e7f8a9b0c";
const image = (attrs: object) => ({
  type: "image",
  attrs: { src: "https://cdn.example.com/a.png", ...attrs },
});
const fileCard = (attrs: object) => ({ type: "fileCard", attrs: { ...attrs } });
const pageMention = (attrs: object) => ({
  type: "pageMention",
  attrs: { id: uuid, spaceId: uuid, label: "Page", ...attrs },
});

const YT = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const embed = (attrs: object) => ({
  type: "embed",
  attrs: { provider: "youtube", url: YT, ...attrs },
});

function invalidError(
  json: unknown,
  options?: { orgId?: string },
): InvalidDocError {
  try {
    assertValidDoc(json, options);
  } catch (error) {
    if (error instanceof InvalidDocError) return error;
    throw error;
  }
  throw new Error("expected assertValidDoc to throw");
}

describe("assertValidDoc", () => {
  it("accepts a document with every supported node and mark", () => {
    expect(() =>
      assertValidDoc(
        doc(
          paragraph(
            text("plain"),
            text("link", [link("https://example.com")]),
            { type: "hardBreak" },
          ),
          { type: "image", attrs: { src: "https://cdn.example.com/a.png" } },
          {
            type: "fileCard",
            attrs: { documentId: uuid, versionId: uuid, name: "a.pdf" },
          },
          {
            type: "callout",
            attrs: { tone: "info" },
            content: [
              paragraph(
                text("marked", [
                  { type: "highlight", attrs: { color: "warning" } },
                ]),
              ),
            ],
          },
          {
            type: "details",
            content: [
              { type: "detailsSummary", content: [text("More")] },
              { type: "detailsContent", content: [paragraph(text("Inside"))] },
            ],
          },
          {
            type: "table",
            content: [
              {
                type: "tableRow",
                content: [
                  {
                    type: "tableHeader",
                    attrs: { colspan: 1, rowspan: 1, colwidth: [180] },
                    content: [paragraph(text("Col A"))],
                  },
                ],
              },
              {
                type: "tableRow",
                content: [
                  {
                    type: "tableCell",
                    attrs: { colspan: 1, rowspan: 1, colwidth: null },
                    content: [paragraph(text("Val 1"))],
                  },
                ],
              },
            ],
          },
          image({ width: 75, caption: "Architecture diagram" }),
        ),
      ),
    ).not.toThrow();
  });

  it("rejects invalid table colwidth and image width/caption", () => {
    const badColwidth = invalidError(
      doc({
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              {
                type: "tableCell",
                attrs: { colwidth: [-5] },
                content: [paragraph(text("bad"))],
              },
            ],
          },
        ],
      }),
    );
    expect(badColwidth.path).toBe(
      "content[0].content[0].content[0].attrs.colwidth",
    );

    const badWidth = invalidError(doc(image({ width: 10 })));
    expect(badWidth.path).toBe("content[0].attrs.width");

    const badCaption = invalidError(doc(image({ caption: "a".repeat(501) })));
    expect(badCaption.path).toBe("content[0].attrs.caption");
  });

  it("rejects invalid callout tones and highlight colors", () => {
    const badCallout = invalidError(
      doc({
        type: "callout",
        attrs: { tone: "purple" },
        content: [paragraph(text("x"))],
      }),
    );
    expect(badCallout.path).toBe("content[0].attrs.tone");

    const badHighlight = invalidError(
      doc(
        paragraph(text("x", [{ type: "highlight", attrs: { color: "#ff0" } }])),
      ),
    );
    expect(badHighlight.path).toBe(
      "content[0].content[0].marks[0].attrs.color",
    );
  });

  it("names the path of an unknown node type", () => {
    const error = invalidError(
      doc(paragraph(text("ok")), {
        type: "blockquote",
        content: [paragraph(text("a"), { type: "widget" })],
      }),
    );
    expect(error).toBeInstanceOf(InvalidDocError);
    expect(error.path).toBe("content[1].content[0].content[1]");
    expect(error.message).toContain('unknown node type "widget"');
  });

  it("treats prototype property names as unknown node types", () => {
    const error = invalidError(doc({ type: "toString" }));
    expect(error.path).toBe("content[0]");
  });

  it("rejects an unknown mark type", () => {
    const error = invalidError(doc(paragraph(text("x", [{ type: "comic" }]))));
    expect(error.path).toBe("content[0].content[0].marks[0]");
    expect(error.message).toContain('unknown mark type "comic"');
  });

  it("rejects an unknown attribute on a node or a mark", () => {
    const onNode = invalidError(
      doc({ type: "heading", attrs: { level: 1, onclick: "x()" } }),
    );
    expect(onNode.message).toContain('unknown attribute "onclick"');
    const onMark = invalidError(
      doc(
        paragraph(
          text("x", [
            { type: "link", attrs: { href: "https://a.com", onclick: "x" } },
          ]),
        ),
      ),
    );
    expect(onMark.message).toContain('unknown attribute "onclick"');
  });

  it("rejects a javascript: link and points at its href", () => {
    const error = invalidError(
      doc(paragraph(text("click", [link("javascript:alert(1)")]))),
    );
    expect(error.path).toBe("content[0].content[0].marks[0].attrs.href");
  });

  it("rejects obfuscated javascript: links", () => {
    expect(() =>
      assertValidDoc(doc(paragraph(text("x", [link("JaVaScRiPt:alert(1)")])))),
    ).toThrow(InvalidDocError);
    expect(() =>
      assertValidDoc(
        doc(paragraph(text("x", [link("  Ja\tvaScRi\nPt :alert(1)")]))),
      ),
    ).toThrow(InvalidDocError);
  });

  it("rejects data:, vbscript: and protocol-relative links", () => {
    for (const href of [
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "//evil.example.com",
      "/know/spaces/1/2",
    ]) {
      expect(() =>
        assertValidDoc(doc(paragraph(text("x", [link(href)])))),
      ).toThrow(InvalidDocError);
    }
  });

  it("rejects an image with an external http URL or a data: URI", () => {
    const external = invalidError(
      doc({ type: "image", attrs: { src: "http://evil.com/x.png" } }),
    );
    expect(external.path).toBe("content[0].attrs.src");
    expect(() =>
      assertValidDoc(
        doc({ type: "image", attrs: { src: "data:image/png;base64,AAAA" } }),
      ),
    ).toThrow(InvalidDocError);
  });

  it("accepts a storage key of an organization", () => {
    expect(() =>
      assertValidDoc(
        doc({
          type: "image",
          attrs: { src: "organizations/abc/uploads/3f2b7c9e.png" },
        }),
      ),
    ).not.toThrow();
  });

  it("rejects a storage key of another organization when orgId is given", () => {
    const error = invalidError(
      doc(paragraph(text("x")), {
        type: "image",
        attrs: { src: "organizations/other/uploads/a.png" },
      }),
      { orgId: "abc" },
    );
    expect(error.path).toBe("content[1].attrs.src");
    expect(error.message).toContain("content[1].attrs.src");
  });

  it("accepts a storage key of the same organization when orgId is given", () => {
    expect(() =>
      assertValidDoc(
        doc({
          type: "image",
          attrs: { src: "organizations/abc/uploads/a.png" },
        }),
        { orgId: "abc" },
      ),
    ).not.toThrow();
  });

  it("does not check the organization of https images", () => {
    expect(() =>
      assertValidDoc(
        doc({ type: "image", attrs: { src: "https://cdn.example.com/a.png" } }),
        { orgId: "abc" },
      ),
    ).not.toThrow();
  });

  it("rejects content the schema does not allow, such as a heading inside a paragraph", () => {
    const error = invalidError(
      doc({
        type: "paragraph",
        content: [
          { type: "heading", attrs: { level: 1 }, content: [text("h")] },
        ],
      }),
    );
    expect(error.message).toMatch(/^Invalid document/);
  });

  it("rejects a root that is not a doc node", () => {
    for (const json of [
      { type: "paragraph", content: [] },
      null,
      "doc",
      [{ type: "doc" }],
    ]) {
      const error = invalidError(json);
      expect(error.path).toBe("");
      expect(error.message).toContain('root node must be of type "doc"');
    }
  });

  it("rejects documents nested deeper than 100 levels", () => {
    let node: object = paragraph(text("deep"));
    for (let level = 0; level < 150; level++) {
      node = { type: "blockquote", content: [node] };
    }
    const error = invalidError(doc(node));
    expect(error.message).toContain("nesting exceeds 100 levels");
  });

  it("rejects malformed structure without throwing raw errors", () => {
    expect(() =>
      assertValidDoc(doc({ type: "paragraph", content: "text" })),
    ).toThrow(InvalidDocError);
    expect(() => assertValidDoc(doc({ type: 42 }))).toThrow(InvalidDocError);
    expect(() => assertValidDoc(doc(paragraph(text(""))))).toThrow(
      InvalidDocError,
    );
  });
});

describe("attribute values", () => {
  it("accepts valid values for every attribute with a rule", () => {
    expect(() =>
      assertValidDoc(
        doc(
          paragraph(
            pageMention({
              spaceName: null,
              archived: true,
              mentionSuggestionChar: "#",
            }),
            pageMention({ id: null, spaceId: null, label: null }),
          ),
          image({ alt: "Logo", title: null }),
          fileCard({
            documentId: "",
            versionId: uuid.toUpperCase(),
            name: "a.pdf",
            mimetype: "application/pdf",
            size: 0,
            versionNumber: 3,
          }),
          { type: "heading", attrs: { level: 6 }, content: [text("h")] },
        ),
      ),
    ).not.toThrow();
  });

  it("rejects an object or an array as an attribute value", () => {
    for (const src of [{}, []]) {
      const error = invalidError(doc(image({ src })));
      expect(error.path).toBe("content[0].attrs.src");
      expect(error.message).toContain('attribute "src"');
    }
  });

  it("rejects NaN and Infinity as numbers", () => {
    for (const size of [NaN, Infinity]) {
      const error = invalidError(doc(fileCard({ size })));
      expect(error.path).toBe("content[0].attrs.size");
    }
  });

  it("rejects a string longer than 2000 characters", () => {
    const error = invalidError(
      doc(image({ src: `https://cdn.example.com/${"a".repeat(5000)}` })),
    );
    expect(error.path).toBe("content[0].attrs.src");
    expect(error.message).toContain('attribute "src"');
  });

  it("rejects a negative file size", () => {
    const error = invalidError(doc(fileCard({ size: -1 })));
    expect(error.path).toBe("content[0].attrs.size");
    expect(error.message).toContain('attribute "size"');
  });

  it("rejects a non-UUID page mention id and file card document id", () => {
    const mentionId = invalidError(
      doc(paragraph(pageMention({ id: "page-1" }))),
    );
    expect(mentionId.path).toBe("content[0].content[0].attrs.id");
    const documentId = invalidError(doc(fileCard({ documentId: "d" })));
    expect(documentId.path).toBe("content[0].attrs.documentId");
  });

  it("rejects a page mention label longer than 500 characters", () => {
    const error = invalidError(
      doc(paragraph(pageMention({ label: "x".repeat(501) }))),
    );
    expect(error.path).toBe("content[0].content[0].attrs.label");
  });

  it("rejects a non-boolean archived flag on a page mention", () => {
    const error = invalidError(
      doc(paragraph(pageMention({ archived: "yes" }))),
    );
    expect(error.path).toBe("content[0].content[0].attrs.archived");
  });

  it("rejects a heading level outside 1-6", () => {
    const error = invalidError(
      doc({ type: "heading", attrs: { level: 9 }, content: [text("h")] }),
    );
    expect(error.path).toBe("content[0].attrs.level");
    expect(error.message).toContain('attribute "level"');
  });

  it("rejects a non-integer version number", () => {
    const error = invalidError(doc(fileCard({ versionNumber: 1.5 })));
    expect(error.path).toBe("content[0].attrs.versionNumber");
  });

  it("rejects a version number below 1", () => {
    const error = invalidError(doc(fileCard({ versionNumber: 0 })));
    expect(error.path).toBe("content[0].attrs.versionNumber");
  });

  it("rejects a non-string alt text on an image", () => {
    const error = invalidError(doc(image({ alt: 42 })));
    expect(error.path).toBe("content[0].attrs.alt");
  });
});

describe("isAllowedLinkHref", () => {
  it.each([
    "https://example.com/a?b=c#d",
    "http://example.com",
    "HTTPS://EXAMPLE.COM",
    "mailto:hr@example.com",
  ])("allows %s", (href) => {
    expect(isAllowedLinkHref(href)).toBe(true);
  });

  it.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    " java script:alert(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "vbscript:msgbox",
    "//evil.example.com",
    "/relative/path",
    "https://",
    "ftp://example.com",
    "",
    undefined,
    42,
  ])("rejects %p", (href) => {
    expect(isAllowedLinkHref(href)).toBe(false);
  });
});

describe("isAllowedImageSrc", () => {
  it.each([
    "https://cdn.example.com/office.png",
    "organizations/abc/uploads/x.png",
    "organizations/abc/images/2026/map.webp",
  ])("allows %s", (src) => {
    expect(isAllowedImageSrc(src)).toBe(true);
  });

  it.each([
    "http://evil.com/x.png",
    "http://localhost:3001/api/v1/files/organizations/abc/x.png",
    "/api/v1/files/organizations/abc/x.png",
    "/files/organizations/abc/x.png?v=2",
    "organizations/abc/../../secret.png",
    "organizations/abc/x\u0000.png",
    "organizations/abc/x\u0001.png",
    "organizations//x.png",
    "organizations/abc",
    "static/organizations/abc/x.png",
    "data:image/png;base64,AAAA",
    "javascript:alert(1)",
    "//evil.example.com/files/organizations/x.png",
    "/\\evil.example.com/files/organizations/x.png",
    "/static/logo.png",
    "blob:https://app/1234",
    "",
    null,
  ])("rejects %p", (src) => {
    expect(isAllowedImageSrc(src)).toBe(false);
  });
});

describe("embed nodes", () => {
  it("accepts a valid embed of every provider", () => {
    expect(() =>
      assertValidDoc(
        doc(
          embed({ caption: "Intro", width: 50 }),
          embed({ provider: "vimeo", url: "https://vimeo.com/76979871" }),
          embed({
            provider: "loom",
            url: "https://www.loom.com/share/0123456789abcdef",
          }),
          embed({
            provider: "figma",
            url: "https://www.figma.com/design/AbCdEf1234567890/x?node-id=1-2",
            height: 480,
          }),
          embed({
            provider: "google-drive",
            url: "https://drive.google.com/file/d/1AbC-dEf_123/view",
            height: 800,
          }),
          paragraph(text("after")),
        ),
      ),
    ).not.toThrow();
  });

  it("rejects a URL outside the allowlist", () => {
    for (const url of [
      "https://evil.example.com/watch?v=dQw4w9WgXcQ",
      "http://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "javascript:alert(1)",
      "https://www.figma.com/design/AbCdEf1234567890?node-id=<x>",
    ]) {
      expect(invalidError(doc(embed({ url }))).path).toBe(
        "content[0].attrs.url",
      );
    }
  });

  it("rejects a provider that does not match the URL", () => {
    expect(invalidError(doc(embed({ provider: "vimeo" }))).path).toBe(
      "content[0].attrs.provider",
    );
    expect(invalidError(doc(embed({ provider: "iframe" }))).path).toBe(
      "content[0].attrs.provider",
    );
  });

  it("rejects an embed without url or provider", () => {
    expect(() => assertValidDoc(doc({ type: "embed" }))).toThrow(
      InvalidDocError,
    );
    expect(() =>
      assertValidDoc(doc({ type: "embed", attrs: { url: YT } })),
    ).toThrow(InvalidDocError);
  });

  it("rejects width, height and caption out of range", () => {
    expect(invalidError(doc(embed({ width: 10 }))).path).toBe(
      "content[0].attrs.width",
    );
    expect(invalidError(doc(embed({ width: 101 }))).path).toBe(
      "content[0].attrs.width",
    );
    expect(invalidError(doc(embed({ height: 279 }))).path).toBe(
      "content[0].attrs.height",
    );
    expect(invalidError(doc(embed({ height: 801 }))).path).toBe(
      "content[0].attrs.height",
    );
    expect(invalidError(doc(embed({ caption: "a".repeat(501) }))).path).toBe(
      "content[0].attrs.caption",
    );
  });

  it("rejects an unknown attribute such as a stored iframe src", () => {
    expect(
      invalidError(doc(embed({ src: "https://evil.example.com" }))).path,
    ).toBe("content[0].attrs");
  });
});

describe("whiteboard node", () => {
  const board = (attrs: object) => ({
    type: "whiteboard",
    attrs: {
      whiteboardId: uuid,
      title: "Flow",
      height: 400,
      previewRevision: 0,
      ...attrs,
    },
  });

  it("accepts a whiteboard reference", () => {
    expect(() => assertValidDoc(doc(board({})))).not.toThrow();
  });

  it("rejects a bad id, height, revision or unknown attribute", () => {
    expect(invalidError(doc(board({ whiteboardId: "x" }))).path).toBe(
      "content[0].attrs.whiteboardId",
    );
    expect(invalidError(doc(board({ height: 5 }))).path).toBe(
      "content[0].attrs.height",
    );
    expect(invalidError(doc(board({ previewRevision: -1 }))).path).toBe(
      "content[0].attrs.previewRevision",
    );
    expect(() => assertValidDoc(doc(board({ scene: "{}" })))).toThrow(
      /unknown attribute "scene"/,
    );
  });
});

describe("video blocks", () => {
  const prefix = "organizations/org1/grow/course1/";
  const videos = { prefix, max: 5 };
  const video = (attrs: object = {}) => ({
    type: "video",
    attrs: {
      key: `${prefix}${uuid}.mp4`,
      name: "Intro.mp4",
      size: 1024,
      ...attrs,
    },
  });

  it("are rejected unless the caller allows videos", () => {
    expect(() => assertValidDoc(doc(video()))).toThrow(
      "video blocks are not allowed here",
    );
    expect(() => assertValidDoc(doc(video()), { videos })).not.toThrow();
  });

  it("accept only a video uploaded under the allowed prefix", () => {
    for (const key of [
      `organizations/org1/grow/other/${uuid}.mp4`,
      `${prefix}${uuid}.pdf`,
      `${prefix}../x/${uuid}.mp4`,
      `${prefix}sub/${uuid}.webm`,
      "https://cdn.example.com/a.mp4",
      "",
    ])
      expect(() => assertValidDoc(doc(video({ key })), { videos })).toThrow(
        InvalidDocError,
      );
    expect(() =>
      assertValidDoc(doc(video({ key: `${prefix}${uuid}.webm` })), { videos }),
    ).not.toThrow();
  });

  it("need a name and a size within the limit", () => {
    for (const attrs of [
      { name: " " },
      { name: "x".repeat(256) },
      { size: -1 },
      { size: 1.5 },
      { size: 1024 * 1024 * 1024 + 1 },
    ])
      expect(() => assertValidDoc(doc(video(attrs)), { videos })).toThrow(
        InvalidDocError,
      );
  });

  it("are at most `max` per document, nested ones included", () => {
    const five = Array.from({ length: 5 }, () => video());
    expect(() => assertValidDoc(doc(...five), { videos })).not.toThrow();
    const nested = {
      type: "blockquote",
      content: [video()],
    };
    expect(() => assertValidDoc(doc(...five, nested), { videos })).toThrow(
      "a document holds at most 5 videos",
    );
  });
});
