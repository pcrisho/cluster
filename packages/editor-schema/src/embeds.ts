/**
 * External content a document may embed. Each provider maps a pasted URL to a
 * deterministic iframe URL; anything else (other hosts, http, look-alike
 * domains, credentials in the URL, unexpected paths) is rejected. The iframe
 * URL is always derived here, never taken from stored content.
 */
export const EMBED_PROVIDERS = [
  "youtube",
  "vimeo",
  "loom",
  "figma",
  "google-drive",
] as const;

export type EmbedProvider = (typeof EMBED_PROVIDERS)[number];

export interface ParsedEmbed {
  provider: EmbedProvider;
  /** The URL as given (trimmed): an https URL of the provider, for "Open in new tab". */
  url: string;
  /** Deterministic URL for the iframe `src`. */
  embedUrl: string;
}

export const EMBED_URL_MAX = 2000;

// The package's lib is ES2022 only; WHATWG URL exists in every runtime that loads it (Node, browsers).
declare const URL: new (input: string) => {
  protocol: string;
  username: string;
  password: string;
  hostname: string;
  pathname: string;
  searchParams: { get(name: string): string | null };
};

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "www.youtube-nocookie.com",
]);
const FIGMA_HOSTS = new Set(["figma.com", "www.figma.com", "embed.figma.com"]);
const FIGMA_KINDS = new Set([
  "file",
  "design",
  "proto",
  "board",
  "slides",
  "deck",
]);

const YOUTUBE_ID = /^[\w-]{11}$/;
const DIGITS = /^\d+$/;
const TOKEN = /^[\w-]+$/;
const FIGMA_KEY = /^[A-Za-z0-9]{10,64}$/;
const FIGMA_NODE_ID = /^[\d:-]{1,64}$/;

export function isEmbedProvider(value: unknown): value is EmbedProvider {
  return (
    typeof value === "string" &&
    (EMBED_PROVIDERS as readonly string[]).includes(value)
  );
}

export function parseEmbedUrl(raw: unknown): ParsedEmbed | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  // `new URL` drops tabs and newlines silently; they would still reach the stored URL.
  if (
    !value ||
    value.length > EMBED_URL_MAX ||
    /[\s\u0000-\u001f\u007f-\u009f]/.test(value)
  )
    return null;
  let url: InstanceType<typeof URL>;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  const path = url.pathname.split("/").filter(Boolean);
  const found = (provider: EmbedProvider, embedUrl: string): ParsedEmbed => ({
    provider,
    url: value,
    embedUrl,
  });

  if (YOUTUBE_HOSTS.has(host)) {
    const id =
      host === "youtu.be"
        ? path[0]
        : path[0] === "watch"
          ? url.searchParams.get("v")
          : path[0] === "embed" || path[0] === "shorts"
            ? path[1]
            : null;
    return id && YOUTUBE_ID.test(id)
      ? found("youtube", `https://www.youtube-nocookie.com/embed/${id}`)
      : null;
  }
  if (host === "vimeo.com" || host === "www.vimeo.com") {
    const [id, hash] = path;
    if (!id || !DIGITS.test(id) || (hash !== undefined && !TOKEN.test(hash)))
      return null;
    return found("vimeo", vimeoUrl(id, hash));
  }
  if (host === "player.vimeo.com") {
    const id = path[0] === "video" ? path[1] : undefined;
    const hash = url.searchParams.get("h") ?? undefined;
    if (!id || !DIGITS.test(id) || (hash !== undefined && !TOKEN.test(hash)))
      return null;
    return found("vimeo", vimeoUrl(id, hash));
  }
  if (host === "loom.com" || host === "www.loom.com") {
    return (path[0] === "share" || path[0] === "embed") &&
      path[1] &&
      TOKEN.test(path[1])
      ? found("loom", `https://www.loom.com/embed/${path[1]}`)
      : null;
  }
  if (FIGMA_HOSTS.has(host)) {
    const [kind, key] = path;
    if (!kind || !FIGMA_KINDS.has(kind) || !key || !FIGMA_KEY.test(key))
      return null;
    const nodeId = url.searchParams.get("node-id");
    if (nodeId !== null && !FIGMA_NODE_ID.test(nodeId)) return null;
    return found(
      "figma",
      `https://embed.figma.com/${kind}/${key}?embed-host=cluster${
        nodeId ? `&node-id=${encodeURIComponent(nodeId)}` : ""
      }`,
    );
  }
  if (host === "drive.google.com") {
    return path[0] === "file" &&
      path[1] === "d" &&
      path[2] &&
      TOKEN.test(path[2])
      ? found(
          "google-drive",
          `https://drive.google.com/file/d/${path[2]}/preview`,
        )
      : null;
  }
  return null;
}

function vimeoUrl(id: string, hash: string | undefined): string {
  return `https://player.vimeo.com/video/${id}${hash ? `?h=${hash}` : ""}`;
}

/** Product names, not translated. */
export const EMBED_PROVIDER_LABELS: Record<EmbedProvider, string> = {
  youtube: "YouTube",
  vimeo: "Vimeo",
  loom: "Loom",
  figma: "Figma",
  "google-drive": "Google Drive",
};
