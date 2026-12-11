import { parseEmbedUrl } from "@cluster/editor-schema"

import {
  EMBED_SLASH_TERMS,
  checkEmbedInput,
  embedAttrs,
  embedFrame,
} from "@/lib/rich-text/embeds"
import { filterSlashItems } from "@/lib/rich-text/slash-filter"

const YT = "https://youtu.be/dQw4w9WgXcQ"
const FIGMA = "https://www.figma.com/design/AbCdEf1234567890/x"

describe("checkEmbedInput", () => {
  it("asks for a URL when the field is empty or blank", () => {
    expect(checkEmbedInput("")).toEqual({ error: "empty" })
    expect(checkEmbedInput("   ")).toEqual({ error: "empty" })
  })

  it("names an unsupported or malformed URL", () => {
    expect(checkEmbedInput("https://example.com/video")).toEqual({
      error: "unsupported",
    })
    expect(checkEmbedInput("youtube")).toEqual({ error: "unsupported" })
    expect(checkEmbedInput("javascript:alert(1)")).toEqual({
      error: "unsupported",
    })
  })

  it("trims and accepts a supported URL", () => {
    expect(checkEmbedInput(`  ${YT} `)).toEqual({ embed: parseEmbedUrl(YT) })
  })
})

describe("embedFrame", () => {
  it("frames a video at 16:9 with no height", () => {
    expect(embedFrame({ provider: "youtube", url: YT })).toMatchObject({
      src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
      href: YT,
      label: "YouTube",
      height: null,
      resizableHeight: false,
    })
  })

  it("gives Figma and Drive a height, the stored one or the default", () => {
    expect(embedFrame({ provider: "figma", url: FIGMA })).toMatchObject({
      height: 480,
      resizableHeight: true,
    })
    expect(
      embedFrame({ provider: "figma", url: FIGMA, height: 600 })
    ).toMatchObject({ height: 600 })
  })

  it("never frames a URL that does not parse or a provider that does not match", () => {
    expect(embedFrame({ provider: "youtube", url: "" })).toBeNull()
    expect(embedFrame({ provider: "youtube", url: "javascript:x" })).toBeNull()
    expect(embedFrame({ provider: "vimeo", url: YT })).toBeNull()
    expect(embedFrame({ provider: "youtube", url: null })).toBeNull()
  })
})

describe("embedAttrs", () => {
  it("builds the attributes of a new embed", () => {
    expect(embedAttrs(parseEmbedUrl(YT)!)).toEqual({
      provider: "youtube",
      url: YT,
      caption: null,
      width: null,
      height: null,
    })
  })

  it("keeps caption and width when the URL changes, and the height only for a framed provider", () => {
    const previous = {
      provider: "figma",
      url: FIGMA,
      caption: "Wireframes",
      width: 60,
      height: 700,
    }
    expect(embedAttrs(parseEmbedUrl(YT)!, previous)).toEqual({
      provider: "youtube",
      url: YT,
      caption: "Wireframes",
      width: 60,
      height: null,
    })
    expect(
      embedAttrs(parseEmbedUrl(`${FIGMA}?node-id=1-2`)!, previous).height
    ).toBe(700)
  })
})

describe("the embed slash item", () => {
  const item = {
    title: "Embed",
    description: "YouTube, Vimeo, Loom, Figma or Google Drive.",
    searchTerms: EMBED_SLASH_TERMS,
  }
  it.each(["embed", "youtube", "vimeo", "loom", "figma", "drive", "incrustar"])(
    "is found by /%s",
    (query) => {
      expect(filterSlashItems([item], query)).toEqual([item])
    }
  )
})
