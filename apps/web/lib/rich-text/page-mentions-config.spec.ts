import {
  normalizePageMentions,
  pageSlashCommands,
} from "@/lib/rich-text/page-mentions-config"

describe("page-mentions-config", () => {
  it("disables search, resolution and slash commands when pageMentions is false (GROW without KNOW)", () => {
    expect(normalizePageMentions(false)).toEqual({
      enabled: false,
      publishedOnly: false,
      openInNewTab: false,
    })
    expect(
      pageSlashCommands({ pageMentions: false, canCreatePage: true })
    ).toEqual({ subpage: false, linkPage: false })
  })

  it("enables publishedOnly + openInNewTab without subpage creation for GROW with KNOW", () => {
    const config = { publishedOnly: true, openInNewTab: true }
    expect(normalizePageMentions(config)).toEqual({
      enabled: true,
      publishedOnly: true,
      openInNewTab: true,
    })
    expect(
      pageSlashCommands({ pageMentions: config, canCreatePage: false })
    ).toEqual({ subpage: false, linkPage: true })
  })

  it("defaults to full KNOW behavior (in-place nav, all readable pages, both slash commands when creating)", () => {
    expect(normalizePageMentions(undefined)).toEqual({
      enabled: true,
      publishedOnly: false,
      openInNewTab: false,
    })
    expect(
      pageSlashCommands({ pageMentions: undefined, canCreatePage: true })
    ).toEqual({ subpage: true, linkPage: true })
  })
})
