import { parseEmbedUrl } from "@cluster/editor-schema";

/**
 * Video links a lesson may embed: each allowed service maps a pasted URL to its embed URL.
 * YouTube, Vimeo, Loom and Google Drive come from the shared normalizer (KNOW embeds use it too);
 * Figma is not a lesson video. Anything else (other hosts, http, look-alike domains, credentials
 * in the URL) is rejected. Microsoft links (SharePoint, OneDrive, Stream and Teams recordings)
 * embed only if the tenant allows it, so the player always offers "Open in new tab" as well.
 */
export function embedUrl(raw: string): string | null {
  const shared = parseEmbedUrl(raw);
  if (shared) return shared.provider === "figma" ? null : shared.embedUrl;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (
    host.endsWith(".sharepoint.com") ||
    host === "onedrive.live.com" ||
    host === "1drv.ms"
  ) {
    return url.toString();
  }
  return null;
}
