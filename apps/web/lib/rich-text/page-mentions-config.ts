export type PageMentionsConfig =
  | boolean
  | {
      /** Only offer PUBLISHED pages in the search popup (used by GROW lessons). */
      publishedOnly?: boolean
      /** Open linked pages in a new browser tab instead of navigating in place. */
      openInNewTab?: boolean
    }

export interface NormalizedPageMentions {
  enabled: boolean
  publishedOnly: boolean
  openInNewTab: boolean
}

/**
 * Normalizes the editor's `pageMentions` prop into primitive flags.
 * - `false` (GROW without KNOW): search/resolve plugins off, `/link` hidden, chips inert.
 * - `true` / `undefined` (KNOW): search all readable pages, navigate in place.
 * - object (GROW with KNOW): fine-grained `publishedOnly` and `openInNewTab`.
 */
export function normalizePageMentions(
  config: PageMentionsConfig | undefined
): NormalizedPageMentions {
  if (config === false) {
    return { enabled: false, publishedOnly: false, openInNewTab: false }
  }
  if (typeof config === "object" && config !== null) {
    return {
      enabled: true,
      publishedOnly: Boolean(config.publishedOnly),
      openInNewTab: Boolean(config.openInNewTab),
    }
  }
  return { enabled: true, publishedOnly: false, openInNewTab: false }
}

/**
 * Decides which page-linking slash commands (`/page` and `/link`) appear for a given editor setup.
 */
export function pageSlashCommands(opts: {
  pageMentions?: PageMentionsConfig
  canCreatePage?: boolean
}): { subpage: boolean; linkPage: boolean } {
  const pm = normalizePageMentions(opts.pageMentions)
  return {
    subpage: pm.enabled && Boolean(opts.canCreatePage),
    linkPage: pm.enabled,
  }
}
