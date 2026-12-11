import {
  EMBED_PROVIDER_LABELS,
  parseEmbedUrl,
  type EmbedProvider,
  type ParsedEmbed,
} from "@cluster/editor-schema"

/** What `/` finds the "Embed" item by, besides its title and hint. */
export const EMBED_SLASH_TERMS = [
  "embed",
  "incrustar",
  "youtube",
  "vimeo",
  "loom",
  "figma",
  "drive",
  "google",
  "video",
]

export const EMBED_HEIGHT = { min: 280, max: 800, default: 480 }

/** Figma and Drive are documents in a frame of the author's height; the others are 16:9 players. */
export const hasFrameHeight = (provider: EmbedProvider) =>
  provider === "figma" || provider === "google-drive"

export interface EmbedNodeAttrs {
  provider: EmbedProvider
  url: string
  caption: string | null
  width: number | null
  height: number | null
}

export type EmbedInputCheck =
  | { embed: ParsedEmbed }
  | { error: "empty" | "unsupported" }

/** The URL typed in the embed dialog: empty, unsupported, or the embed it makes. */
export function checkEmbedInput(raw: string): EmbedInputCheck {
  const value = raw.trim()
  if (!value) return { error: "empty" }
  const embed = parseEmbedUrl(value)
  return embed ? { embed } : { error: "unsupported" }
}

export interface EmbedFrame {
  /** Iframe `src`, always derived from the stored URL. */
  src: string
  /** The original URL, for "Open in new tab". */
  href: string
  label: string
  /** Pixel height of the frame; null for a 16:9 player. */
  height: number | null
  resizableHeight: boolean
}

/** How a stored embed is framed, or null when it must not be (bad URL or provider). */
export function embedFrame(attrs: Record<string, unknown>): EmbedFrame | null {
  const parsed = parseEmbedUrl(attrs.url)
  if (!parsed || parsed.provider !== attrs.provider) return null
  const resizableHeight = hasFrameHeight(parsed.provider)
  return {
    src: parsed.embedUrl,
    href: parsed.url,
    label: EMBED_PROVIDER_LABELS[parsed.provider],
    height: resizableHeight
      ? typeof attrs.height === "number"
        ? attrs.height
        : EMBED_HEIGHT.default
      : null,
    resizableHeight,
  }
}

/** Attributes for an embed of `parsed`; an edited embed keeps its caption, width and (when it still applies) height. */
export function embedAttrs(
  parsed: ParsedEmbed,
  previous?: Record<string, unknown>
): EmbedNodeAttrs {
  const num = (v: unknown) => (typeof v === "number" ? v : null)
  return {
    provider: parsed.provider,
    url: parsed.url,
    caption: typeof previous?.caption === "string" ? previous.caption : null,
    width: num(previous?.width),
    height: hasFrameHeight(parsed.provider) ? num(previous?.height) : null,
  }
}
