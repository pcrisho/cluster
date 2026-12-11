import { ALLOWED_TAGS, renderRichText } from "./render"

const doc = (attrs: object) =>
  JSON.stringify({ type: "doc", content: [{ type: "embed", attrs }] })

const board = (title: string) =>
  JSON.stringify({
    type: "doc",
    content: [
      {
        type: "whiteboard",
        attrs: {
          whiteboardId: "3f2b7c9e-1a4d-4b8e-9c2a-5d6e7f8a9b0c",
          title,
          height: 400,
          previewRevision: 2,
        },
      },
    ],
  })

describe("renderRichText with embeds", () => {
  it("renders an embed as a link to its URL, never as an iframe", () => {
    const html = renderRichText(
      doc({
        provider: "youtube",
        url: "https://youtu.be/dQw4w9WgXcQ",
        caption: "Intro",
      })
    )
    expect(html).toContain('data-type="embed"')
    expect(html).toContain('href="https://youtu.be/dQw4w9WgXcQ"')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).toContain(">Intro</a>")
    expect(html).not.toContain("<iframe")
  })

  it("emits no link for a URL that is not of an allowed provider", () => {
    const html = renderRichText(
      doc({ provider: "youtube", url: "javascript:alert(1)" })
    )
    expect(html).not.toContain("href")
    expect(html).not.toContain("javascript:")
  })

  it("does not let the sanitizer keep iframes", () => {
    expect(ALLOWED_TAGS).not.toContain("iframe")
  })
})

describe("renderRichText with whiteboards", () => {
  it("renders an embedded board as a readable placeholder, never its scene", () => {
    const html = renderRichText(board("Flow"))
    expect(html).toContain("whiteboard-placeholder")
    expect(html).toContain("Flow")
    expect(html).not.toContain("3f2b7c9e")
  })

  it("escapes the title", () => {
    expect(renderRichText(board("<img src=x onerror=alert(1)>"))).not.toContain(
      "<img"
    )
  })
})
