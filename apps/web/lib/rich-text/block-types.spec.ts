import { normalizeLinkUrl } from "./block-types"

describe("normalizeLinkUrl", () => {
  it("keeps valid http, https and mailto links", () => {
    expect(normalizeLinkUrl("https://clusterhq.app/docs")).toBe(
      "https://clusterhq.app/docs"
    )
    expect(normalizeLinkUrl("http://localhost:3000")).toBe(
      "http://localhost:3000"
    )
    expect(normalizeLinkUrl("mailto:team@cluster.example")).toBe(
      "mailto:team@cluster.example"
    )
  })

  it("prepends https:// to bare domains", () => {
    expect(normalizeLinkUrl("  notion.so/guides  ")).toBe(
      "https://notion.so/guides"
    )
  })

  it("rejects empty values and unsafe protocols", () => {
    expect(normalizeLinkUrl("")).toBeNull()
    expect(normalizeLinkUrl("   ")).toBeNull()
    expect(normalizeLinkUrl("javascript:alert(1)")).toBeNull()
    expect(normalizeLinkUrl("data:text/html,<script>")).toBeNull()
    expect(normalizeLinkUrl("ftp://files.example.com")).toBeNull()
    expect(normalizeLinkUrl("not a url")).toBeNull()
  })
})
