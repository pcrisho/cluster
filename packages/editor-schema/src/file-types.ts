/**
 * The file types Cluster accepts, shared by the API (validation), the web (file pickers, messages,
 * previews) and every feature that stores uploads (KNOW pages and spaces, GROW lessons).
 *
 * - `image` kind: shown inside a document body (the `image` node).
 * - `document` kind: attached as a file (`fileCard`, attached files, lesson files); every image
 *   type is also a document, and some (HEIC, SVG) are only that: they are downloaded, never shown.
 * - `attachment` kind: a KNOW file: any document, plus the code files (`CODE_TYPES`) whose group the
 *   instance turned on. Code is stored and served as plain text, never as something a browser runs.
 * - `video` kind: a GROW video lesson, played by the browser as is (no transcoding).
 * - `spreadsheet` kind: a workbook for the bulk import (`.xlsx` only, read by the API, never shown).
 *
 * Works on `Uint8Array` so it runs in the browser too.
 */

export type FileSignature =
  | "pdf"
  | "zip"
  | "cfb"
  | "text"
  | "code"
  | "jpeg"
  | "png"
  | "webp"
  | "gif"
  | "bmp"
  | "avif"
  | "heic"
  | "svg"
  | "mp4"
  | "webm";

export type FileKind =
  | "image"
  | "document"
  | "attachment"
  | "video"
  | "spreadsheet";

/** Code files are allowed by group: `scripts` holds what a double click can run. */
export type FileGroup = "code" | "scripts";

export interface FileType {
  /** Canonical type, stored and sent back as `Content-Type`. */
  mime: string;
  /** Other types browsers send for the same files. */
  aliases?: readonly string[];
  /** Lower case, without the dot; the first one names stored objects. */
  extensions: readonly string[];
  label: string;
  signature: FileSignature;
  /** Allowed in a document body. */
  inline: boolean;
  /** Shown in the in-app viewer. */
  preview: boolean;
  /** Only code files: the instance switch they depend on. */
  group?: FileGroup;
}

const OOXML = "application/vnd.openxmlformats-officedocument";

export const FILE_TYPES: readonly FileType[] = [
  {
    mime: "image/jpeg",
    aliases: ["image/jpg", "image/pjpeg"],
    extensions: ["jpg", "jpeg", "jpe", "jfif"],
    label: "JPEG image",
    signature: "jpeg",
    inline: true,
    preview: true,
  },
  {
    mime: "image/png",
    extensions: ["png"],
    label: "PNG image",
    signature: "png",
    inline: true,
    preview: true,
  },
  {
    mime: "image/webp",
    extensions: ["webp"],
    label: "WebP image",
    signature: "webp",
    inline: true,
    preview: true,
  },
  {
    mime: "image/gif",
    extensions: ["gif"],
    label: "GIF image",
    signature: "gif",
    inline: true,
    preview: true,
  },
  {
    mime: "image/bmp",
    aliases: ["image/x-ms-bmp", "image/x-bmp"],
    extensions: ["bmp"],
    label: "BMP image",
    signature: "bmp",
    inline: true,
    preview: true,
  },
  {
    mime: "image/avif",
    extensions: ["avif"],
    label: "AVIF image",
    signature: "avif",
    inline: true,
    preview: true,
  },
  {
    mime: "image/heic",
    aliases: ["image/heif", "image/heic-sequence", "image/heif-sequence"],
    extensions: ["heic", "heif"],
    label: "HEIC image",
    signature: "heic",
    inline: false,
    preview: false,
  },
  // Never shown: an SVG can carry scripts. Downloaded only.
  {
    mime: "image/svg+xml",
    extensions: ["svg"],
    label: "SVG image",
    signature: "svg",
    inline: false,
    preview: false,
  },
  {
    mime: "application/pdf",
    extensions: ["pdf"],
    label: "PDF",
    signature: "pdf",
    inline: false,
    preview: true,
  },
  {
    mime: "application/msword",
    extensions: ["doc"],
    label: "Word document",
    signature: "cfb",
    inline: false,
    preview: false,
  },
  {
    mime: `${OOXML}.wordprocessingml.document`,
    extensions: ["docx"],
    label: "Word document",
    signature: "zip",
    inline: false,
    preview: false,
  },
  {
    mime: "application/vnd.ms-excel",
    extensions: ["xls"],
    label: "Excel spreadsheet",
    signature: "cfb",
    inline: false,
    preview: false,
  },
  {
    mime: `${OOXML}.spreadsheetml.sheet`,
    extensions: ["xlsx"],
    label: "Excel spreadsheet",
    signature: "zip",
    inline: false,
    preview: false,
  },
  {
    mime: "application/vnd.ms-powerpoint",
    extensions: ["ppt"],
    label: "PowerPoint presentation",
    signature: "cfb",
    inline: false,
    preview: false,
  },
  {
    mime: `${OOXML}.presentationml.presentation`,
    extensions: ["pptx"],
    label: "PowerPoint presentation",
    signature: "zip",
    inline: false,
    preview: false,
  },
  // Power BI has no registered type; browsers send an empty one or application/octet-stream.
  {
    mime: "application/vnd.ms-powerbi",
    extensions: ["pbix"],
    label: "Power BI report",
    signature: "zip",
    inline: false,
    preview: false,
  },
  {
    mime: "application/vnd.ms-powerbi.template",
    extensions: ["pbit"],
    label: "Power BI template",
    signature: "zip",
    inline: false,
    preview: false,
  },
  {
    mime: "text/csv",
    aliases: ["application/csv", "text/x-csv"],
    extensions: ["csv"],
    label: "CSV",
    signature: "text",
    inline: false,
    preview: false,
  },
  {
    mime: "text/plain",
    extensions: ["txt"],
    label: "Text file",
    signature: "text",
    inline: false,
    preview: false,
  },
  {
    mime: "application/zip",
    aliases: ["application/x-zip-compressed", "application/x-zip"],
    extensions: ["zip"],
    label: "ZIP archive",
    signature: "zip",
    inline: false,
    preview: false,
  },
];

const codeTypes = (group: FileGroup, languages: string): FileType[] =>
  languages.split(" ").map((extensions) => ({
    mime: "text/plain",
    extensions: extensions.split("/"),
    label: "Code file",
    signature: "code",
    inline: false,
    preview: false,
    group,
  }));

/** One entry per language, its extensions separated by "/". `.env` is left out: it holds secrets. */
export const CODE_TYPES: readonly FileType[] = [
  ...codeTypes(
    "code",
    "py ipynb ts tsx jsx java kt cs go rs rb php c h cpp hpp swift scala dart lua r sql css scss less vue svelte json yaml/yml toml ini properties xml graphql proto tf md diff/patch log",
  ),
  ...codeTypes("scripts", "js/mjs/cjs html/htm sh bash zsh ps1 psm1 bat cmd"),
];

/** Played by every current browser without transcoding: MP4 (H.264 + AAC) and WebM. */
export const VIDEO_TYPES: readonly FileType[] = [
  {
    mime: "video/mp4",
    extensions: ["mp4"],
    label: "MP4 video",
    signature: "mp4",
    inline: false,
    preview: false,
  },
  {
    mime: "video/webm",
    extensions: ["webm"],
    label: "WebM video",
    signature: "webm",
    inline: false,
    preview: false,
  },
];

/** The bulk import's workbook: the `.xlsx` entry of the catalog, nothing else. */
export const SPREADSHEET_TYPES: readonly FileType[] = FILE_TYPES.filter((t) =>
  t.extensions.includes("xlsx"),
);

export const IMAGE_MAX_BYTES = 20 * 1024 * 1024;
export const DOCUMENT_MAX_BYTES = 50 * 1024 * 1024;
export const VIDEO_MAX_BYTES = 1024 * 1024 * 1024;
export const SPREADSHEET_MAX_BYTES = 5 * 1024 * 1024;

export const MAX_BYTES: Record<FileKind, number> = {
  image: IMAGE_MAX_BYTES,
  document: DOCUMENT_MAX_BYTES,
  attachment: DOCUMENT_MAX_BYTES,
  video: VIDEO_MAX_BYTES,
  spreadsheet: SPREADSHEET_MAX_BYTES,
};

const DOCUMENT_TYPE_ERROR =
  "This file type isn't supported. Upload a PDF, Word, Excel, PowerPoint, Power BI, CSV, text, ZIP or image file.";

/** Shown when a file is rejected for its type. */
export const TYPE_ERROR: Record<FileKind, string> = {
  image:
    "This image type isn't supported. Use a JPEG, PNG, WebP, GIF, BMP or AVIF image.",
  document: DOCUMENT_TYPE_ERROR,
  attachment: DOCUMENT_TYPE_ERROR,
  video:
    "This video type isn't supported. Upload an MP4 (H.264) or WebM video.",
  spreadsheet: "Only Excel workbooks (.xlsx) can be imported.",
};

/** Shown when a file is over the limit. */
export const SIZE_ERROR: Record<FileKind, string> = {
  image: "Images can be up to 20 MB.",
  document: "Files can be up to 50 MB.",
  attachment: "Files can be up to 50 MB.",
  video: "Videos can be up to 1 GB.",
  spreadsheet: "Workbooks can be up to 5 MB.",
};

/** Types that say nothing about the file; the extension decides instead. */
const GENERIC_MIMES = new Set([
  "",
  "application/octet-stream",
  "binary/octet-stream",
]);

export function typesOfKind(kind: FileKind): readonly FileType[] {
  if (kind === "video") return VIDEO_TYPES;
  if (kind === "spreadsheet") return SPREADSHEET_TYPES;
  if (kind === "attachment") return [...FILE_TYPES, ...CODE_TYPES];
  return kind === "image" ? FILE_TYPES.filter((t) => t.inline) : FILE_TYPES;
}

export function fileTypeByMime(
  mime: string,
  kind: FileKind = "document",
): FileType | null {
  const m = mime.toLowerCase();
  return (
    typesOfKind(kind).find((t) => t.mime === m || t.aliases?.includes(m)) ??
    null
  );
}

export function fileTypeByName(
  name: string,
  kind: FileKind = "document",
): FileType | null {
  const dot = name.lastIndexOf(".");
  if (dot < 0) return null;
  const ext = name.slice(dot + 1).toLowerCase();
  return typesOfKind(kind).find((t) => t.extensions.includes(ext)) ?? null;
}

/**
 * Control characters and the ones that change the text direction: they hide a name's real extension.
 */
const UNSAFE_NAME_CHARS = /[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;

/** The name a file is stored and downloaded with, before its type is decided. */
export function cleanFileName(name: string): string {
  return name.replace(UNSAFE_NAME_CHARS, "").trim();
}

/** A name always carries an extension of its type: one without any gets the type's own. */
export function storedFileName(name: string, type: FileType): string {
  return name.includes(".") ? name : `${name}.${type.extensions[0]}`;
}

/**
 * The types a file could be. A document is downloaded with its own name, so the name's extension
 * decides and the declared type counts only when there is none: otherwise a script declared as plain
 * text, or an installer declared as Word, would be accepted and keep its name. The other kinds never
 * give the name back.
 */
function candidateTypes(
  kind: FileKind,
  name: string,
  declaredMime: string,
): FileType[] {
  const byName = fileTypeByName(name, kind);
  const declared = GENERIC_MIMES.has(declaredMime.toLowerCase())
    ? null
    : fileTypeByMime(declaredMime, kind);
  const keepsName = kind === "document" || kind === "attachment";
  const candidates =
    keepsName && name.includes(".") ? [byName] : [declared, byName];
  return candidates.filter((type) => type !== null);
}

/**
 * The type a file is stored as, or null when it is not accepted: the first candidate whose signature
 * matches the content, so a CSV that Windows declares as Excel is still a CSV and a PNG declared as
 * JPEG is rejected.
 */
export function resolveFileType(
  kind: FileKind,
  name: string,
  declaredMime: string,
  content: Uint8Array,
): { mime: string; extension: string; type: FileType } | null {
  const type = candidateTypes(kind, name, declaredMime).find((t) =>
    matchesSignature(content, t.signature),
  );
  if (!type) return null;
  // Code is stored under a plain text key: its content type comes from the key's extension.
  const extension = type.group ? "txt" : type.extensions[0];
  return { mime: type.mime, extension, type };
}

/** Whether a declared type or file name could be accepted at all (checked before the content arrives). */
export function isCandidateFile(
  kind: FileKind,
  name: string,
  declaredMime: string,
): boolean {
  return candidateTypes(kind, name, declaredMime).length > 0;
}

/** A file whose content the text viewer can show: plain text, CSV and code. */
export function isTextType(type: FileType): boolean {
  return type.signature === "text" || type.signature === "code";
}

export function canPreview(mime: string): boolean {
  return fileTypeByMime(mime)?.preview ?? false;
}

/**
 * Value for `<input type="file" accept>`: types and extensions, code files only by extension (they
 * share the plain text type) and only of the `groups` that are on.
 */
export function acceptAttribute(
  kind: FileKind,
  groups: readonly FileGroup[] = [],
): string {
  return typesOfKind(kind)
    .filter((t) => !t.group || groups.includes(t.group))
    .flatMap((t) => [
      ...(t.group ? [] : [t.mime]),
      ...t.extensions.map((e) => `.${e}`),
    ])
    .join(",");
}

export function matchesSignature(
  content: Uint8Array,
  signature: FileSignature,
): boolean {
  const at = (offset: number, ...values: number[]) =>
    content.length >= offset + values.length &&
    values.every((v, i) => content[offset + i] === v);
  const ascii = (offset: number, text: string) =>
    at(offset, ...Array.from(text, (c) => c.charCodeAt(0)));

  switch (signature) {
    case "jpeg":
      return at(0, 0xff, 0xd8, 0xff);
    case "png":
      return at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case "webp":
      return ascii(0, "RIFF") && ascii(8, "WEBP");
    case "gif":
      return ascii(0, "GIF87a") || ascii(0, "GIF89a");
    case "bmp":
      return ascii(0, "BM") && content.length >= 6;
    case "pdf":
      return ascii(0, "%PDF");
    case "zip":
      return at(0, 0x50, 0x4b) && [0x03, 0x05, 0x07].includes(content[2]);
    case "cfb":
      return at(0, 0xd0, 0xcf, 0x11, 0xe0);
    case "text":
      return isText(content);
    case "code":
      // Some Windows tools save scripts as UTF-16, which is full of NUL bytes: its mark tells it apart.
      return at(0, 0xff, 0xfe) || at(0, 0xfe, 0xff) || isText(content);
    case "avif":
      return ftypBrands(content).some((b) => b === "avif" || b === "avis");
    case "heic": {
      const brands = ftypBrands(content);
      if (brands.some((b) => b === "avif" || b === "avis")) return false;
      return brands.some((b) => HEIF_BRANDS.has(b));
    }
    case "svg":
      return isSvg(content);
    case "mp4": {
      const major = ftypBrands(content)[0];
      return !!major && !NOT_MP4_VIDEO.has(major) && !HEIF_BRANDS.has(major);
    }
    case "webm":
      // EBML header whose DocType is "webm" (Matroska `.mkv` shares the header, often won't play).
      return (
        at(0, 0x1a, 0x45, 0xdf, 0xa3) &&
        String.fromCharCode(...content.subarray(4, 64)).includes("webm")
      );
  }
}

/** `ftyp` major brands that are not an MP4 video a browser plays: QuickTime, still images, audio. */
const NOT_MP4_VIDEO = new Set(["qt  ", "avif", "avis", "M4A ", "M4B ", "M4P "]);

const HEIF_BRANDS = new Set([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "heim",
  "heis",
  "mif1",
  "msf1",
]);

/** Major and compatible brands of a leading ISO-BMFF `ftyp` box. */
function ftypBrands(content: Uint8Array): string[] {
  if (content.length < 16) return [];
  const text = (from: number) =>
    String.fromCharCode(...content.subarray(from, from + 4));
  if (text(4) !== "ftyp") return [];
  const size =
    ((content[0] << 24) |
      (content[1] << 16) |
      (content[2] << 8) |
      content[3]) >>>
    0;
  const end = Math.min(size, content.length, 256);
  const brands = [text(8)];
  for (let i = 16; i + 4 <= end; i += 4) brands.push(text(i));
  return brands;
}

/** No NUL bytes in the first 8 KB: a best effort, text has no signature. */
function isText(content: Uint8Array): boolean {
  const head = content.subarray(0, 8192);
  return !head.includes(0);
}

/** XML text whose first element is `<svg`, after an optional BOM, declaration, comments and doctype. */
function isSvg(content: Uint8Array): boolean {
  if (!isText(content)) return false;
  const head =
    content[0] === 0xef && content[1] === 0xbb && content[2] === 0xbf
      ? content.subarray(3, 4096)
      : content.subarray(0, 4096);
  // Latin-1 is enough to find the first element: every character that matters is ASCII.
  const text = String.fromCharCode(...head).replace(
    /^\s*(<\?xml[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|\s+)*/i,
    "",
  );
  return /^<svg[\s>/]/i.test(text);
}
