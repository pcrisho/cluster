import { getSchema } from "@tiptap/core";
import { Node as ProseMirrorNode, type Schema } from "@tiptap/pm/model";

import { parseEmbedUrl } from "./embeds";
import { schemaExtensions } from "./extensions";
import { EDITOR_TONES, isEditorTone } from "./tones";
import { VIDEO_MAX_BYTES } from "./file-types";
import { countVideos } from "./videos";

const MAX_DEPTH = 100;
const LINK_HREF = /^(?:https?:\/\/[^/?#]+|mailto:.+)/i;
const HTTPS_ORIGIN = /^https:\/\/[^/?#]+/i;
const STORAGE_KEY = /^organizations\/[^/\s]+\/[^\s]+$/;

export class InvalidDocError extends Error {
  readonly path: string;

  constructor(reason: string, path = "") {
    super(
      path
        ? `Invalid document at ${path}: ${reason}`
        : `Invalid document: ${reason}`,
    );
    this.name = "InvalidDocError";
    this.path = path;
  }
}

/** Links may only point to web or mail addresses; `javascript:`, `data:` and protocol-relative URLs are rejected. */
export function isAllowedLinkHref(href: unknown): boolean {
  if (typeof href !== "string") return false;
  return LINK_HREF.test(withoutControls(href));
}

export interface ValidateDocOptions {
  /** When set, storage keys must belong to this organization. */
  orgId?: string;
  /**
   * Allows `video` blocks (GROW lessons): each key is `prefix` + `<id>.mp4|webm`, at most `max` of
   * them. Without it a video block is invalid.
   */
  videos?: { prefix: string; max: number };
}

const VIDEO_FILE = /^[\w-]+\.(mp4|webm)$/;

/**
 * Images are either absolute https URLs or storage keys
 * (`organizations/<org>/…`), never URLs of the API or of the storage.
 */
export function isAllowedImageSrc(src: unknown): boolean {
  if (typeof src !== "string") return false;
  const value = withoutControls(src);
  if (HTTPS_ORIGIN.test(value)) return true;
  // A key with stripped characters (whitespace, control chars) is malformed.
  return (
    value === src && STORAGE_KEY.test(src) && !src.split("/").includes("..")
  );
}

let editorSchema: Schema | undefined;

function getEditorSchema(): Schema {
  editorSchema ??= getSchema(schemaExtensions);
  return editorSchema;
}

/**
 * Throws `InvalidDocError` unless `json` is a document the shared schema
 * accepts. Shape, type, attribute and URL checks run first so the errors name
 * the offending node; ProseMirror's own check runs last.
 */
export function assertValidDoc(
  json: unknown,
  options: ValidateDocOptions = {},
): void {
  const schema = getEditorSchema();
  if (!isRecord(json) || json.type !== "doc") {
    throw new InvalidDocError('root node must be of type "doc"');
  }
  checkNode(json, "", 0, schema, options);
  if (options.videos && countVideos(json) > options.videos.max) {
    throw new InvalidDocError(
      `a document holds at most ${options.videos.max} videos`,
    );
  }
  try {
    ProseMirrorNode.fromJSON(schema, json).check();
  } catch (error) {
    throw new InvalidDocError(
      error instanceof Error
        ? error.message
        : "content does not match the schema",
    );
  }
}

function checkNode(
  value: unknown,
  path: string,
  depth: number,
  schema: Schema,
  options: ValidateDocOptions,
): void {
  if (depth > MAX_DEPTH) {
    throw new InvalidDocError(`nesting exceeds ${MAX_DEPTH} levels`, path);
  }
  if (!isRecord(value) || typeof value.type !== "string") {
    throw new InvalidDocError(
      "node must be an object with a string type",
      path,
    );
  }
  const type = value.type;
  if (!hasOwn(schema.nodes, type)) {
    throw new InvalidDocError(`unknown node type "${type}"`, path);
  }
  const attrs = checkAttrs(
    value.attrs,
    schema.nodes[type].spec.attrs ?? {},
    `"${type}" node`,
    path,
    type,
  );
  if (type === "image")
    checkImageSrc(attrs.src, child(path, "attrs.src"), options);
  if (type === "embed") checkEmbed(attrs, path);
  if (type === "video") checkVideo(attrs, path, options);
  if (value.marks !== undefined) {
    if (!Array.isArray(value.marks)) {
      throw new InvalidDocError("marks must be an array", child(path, "marks"));
    }
    value.marks.forEach((mark, index) =>
      checkMark(mark, child(path, `marks[${index}]`), schema),
    );
  }
  if (value.content !== undefined) {
    if (!Array.isArray(value.content)) {
      throw new InvalidDocError(
        "content must be an array",
        child(path, "content"),
      );
    }
    value.content.forEach((node, index) =>
      checkNode(
        node,
        child(path, `content[${index}]`),
        depth + 1,
        schema,
        options,
      ),
    );
  }
}

function checkImageSrc(
  src: unknown,
  path: string,
  options: ValidateDocOptions,
): void {
  if (!isAllowedImageSrc(src)) {
    throw new InvalidDocError(
      "image src must be https or an organizations/ storage key",
      path,
    );
  }
  const key = src as string;
  const isKey = !HTTPS_ORIGIN.test(withoutControls(key));
  if (
    options.orgId !== undefined &&
    isKey &&
    !key.startsWith(`organizations/${options.orgId}/`)
  ) {
    throw new InvalidDocError(
      "image key must belong to this organization",
      path,
    );
  }
}

/** Runs even when attributes are missing: an embed needs a URL of an allowed provider, and that provider. */
function checkEmbed(attrs: Record<string, unknown>, path: string): void {
  const parsed = parseEmbedUrl(attrs.url);
  if (!parsed) {
    throw new InvalidDocError(
      "embed url must be an https URL of YouTube, Vimeo, Loom, Figma or Google Drive",
      child(path, "attrs.url"),
    );
  }
  if (attrs.provider !== parsed.provider) {
    throw new InvalidDocError(
      `embed provider must be "${parsed.provider}" for this url`,
      child(path, "attrs.provider"),
    );
  }
}

function checkVideo(
  attrs: Record<string, unknown>,
  path: string,
  options: ValidateDocOptions,
): void {
  const allowed = options.videos;
  if (!allowed)
    throw new InvalidDocError("video blocks are not allowed here", path);
  const { key, name, size } = attrs;
  if (
    typeof key !== "string" ||
    !key.startsWith(allowed.prefix) ||
    !VIDEO_FILE.test(key.slice(allowed.prefix.length))
  ) {
    throw new InvalidDocError(
      "video key must be a video uploaded to this course",
      child(path, "attrs.key"),
    );
  }
  if (typeof name !== "string" || name.trim() === "" || name.length > 255) {
    throw new InvalidDocError(
      "video name must be 1 to 255 characters",
      child(path, "attrs.name"),
    );
  }
  if (
    !Number.isInteger(size) ||
    (size as number) < 0 ||
    (size as number) > VIDEO_MAX_BYTES
  ) {
    throw new InvalidDocError(
      "video size must be an integer within the video limit",
      child(path, "attrs.size"),
    );
  }
}

function checkMark(value: unknown, path: string, schema: Schema): void {
  if (!isRecord(value) || typeof value.type !== "string") {
    throw new InvalidDocError(
      "mark must be an object with a string type",
      path,
    );
  }
  const type = value.type;
  if (!hasOwn(schema.marks, type)) {
    throw new InvalidDocError(`unknown mark type "${type}"`, path);
  }
  const attrs = checkAttrs(
    value.attrs,
    schema.marks[type].spec.attrs ?? {},
    `"${type}" mark`,
    path,
    type,
  );
  if (type === "link" && !isAllowedLinkHref(attrs.href)) {
    throw new InvalidDocError(
      "link href must be http, https or mailto",
      child(path, "attrs.href"),
    );
  }
}

type AttrRule = {
  test: (value: unknown) => boolean;
  reason: string;
  allowArray?: boolean;
};

const MAX_ATTR_STRING = 2000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isUuid = (value: unknown): boolean =>
  typeof value === "string" && UUID.test(value);
const isText = (max: number) => (value: unknown) =>
  typeof value === "string" && value.length <= max;
const orNull = (test: (value: unknown) => boolean) => (value: unknown) =>
  value === null || test(value);
const isInteger = (min: number, max: number) => (value: unknown) =>
  Number.isInteger(value) &&
  (value as number) >= min &&
  (value as number) <= max;

const rule = (
  test: (value: unknown) => boolean,
  reason: string,
  allowArray = false,
): AttrRule => ({
  test,
  reason,
  allowArray,
});

const isColwidth = (value: unknown): boolean =>
  value === null ||
  (Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= 50 &&
    value.every(
      (n) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 2000,
    ));

const TABLE_CELL_RULES: Record<string, AttrRule> = {
  colspan: rule(isInteger(1, 50), "must be an integer from 1 to 50"),
  rowspan: rule(isInteger(1, 50), "must be an integer from 1 to 50"),
  colwidth: rule(
    isColwidth,
    "must be null or an array of column widths (1..2000)",
    true,
  ),
};

// Checked on top of the generic primitive check, only for attributes present.
const ATTR_RULES: Record<string, Record<string, AttrRule>> = {
  pageMention: {
    id: rule(orNull(isUuid), "must be null or a UUID"),
    spaceId: rule(orNull(isUuid), "must be null or a UUID"),
    label: rule(
      orNull(isText(500)),
      "must be null or a string of at most 500 characters",
    ),
    spaceName: rule(
      orNull(isText(500)),
      "must be null or a string of at most 500 characters",
    ),
    archived: rule((value) => typeof value === "boolean", "must be a boolean"),
    mentionSuggestionChar: rule(
      isText(5),
      "must be a string of at most 5 characters",
    ),
  },
  fileCard: {
    documentId: rule(
      (value) => value === "" || isUuid(value),
      "must be an empty string or a UUID",
    ),
    versionId: rule(
      (value) => value === "" || isUuid(value),
      "must be an empty string or a UUID",
    ),
    name: rule(isText(500), "must be a string of at most 500 characters"),
    mimetype: rule(isText(255), "must be a string of at most 255 characters"),
    size: rule(
      (value) => typeof value === "number" && value >= 0,
      "must be a number >= 0",
    ),
    versionNumber: rule(
      isInteger(1, Number.MAX_SAFE_INTEGER),
      "must be an integer >= 1",
    ),
  },
  image: {
    alt: rule(
      orNull(isText(1000)),
      "must be null or a string of at most 1000 characters",
    ),
    title: rule(
      orNull(isText(1000)),
      "must be null or a string of at most 1000 characters",
    ),
    width: rule(
      orNull(isInteger(25, 100)),
      "must be null or an integer percentage from 25 to 100",
    ),
    caption: rule(
      orNull(isText(500)),
      "must be null or a string of at most 500 characters",
    ),
  },
  embed: {
    caption: rule(
      orNull(isText(500)),
      "must be null or a string of at most 500 characters",
    ),
    width: rule(
      orNull(isInteger(25, 100)),
      "must be null or an integer percentage from 25 to 100",
    ),
    height: rule(
      orNull(isInteger(280, 800)),
      "must be null or an integer from 280 to 800",
    ),
  },
  whiteboard: {
    whiteboardId: rule(
      (value) => value === "" || isUuid(value),
      "must be an empty string or a UUID",
    ),
    title: rule(isText(500), "must be a string of at most 500 characters"),
    height: rule(isInteger(160, 2000), "must be an integer from 160 to 2000"),
    previewRevision: rule(
      isInteger(0, Number.MAX_SAFE_INTEGER),
      "must be an integer >= 0",
    ),
  },
  heading: {
    level: rule(isInteger(1, 6), "must be an integer from 1 to 6"),
  },
  callout: {
    tone: rule(isEditorTone, `must be one of ${EDITOR_TONES.join(", ")}`),
  },
  highlight: {
    color: rule(
      orNull(isEditorTone),
      `must be null or one of ${EDITOR_TONES.join(", ")}`,
    ),
  },
  tableCell: TABLE_CELL_RULES,
  tableHeader: TABLE_CELL_RULES,
};

function checkAttrs(
  attrs: unknown,
  allowed: Record<string, unknown>,
  owner: string,
  path: string,
  type: string,
): Record<string, unknown> {
  if (attrs === undefined) return {};
  if (!isRecord(attrs)) {
    throw new InvalidDocError(`attrs of ${owner} must be an object`, path);
  }
  for (const key of Object.keys(attrs)) {
    if (!hasOwn(allowed, key)) {
      throw new InvalidDocError(
        `unknown attribute "${key}" on ${owner}`,
        child(path, "attrs"),
      );
    }
    const value = attrs[key];
    const attrRule = hasOwn(ATTR_RULES, type)
      ? ATTR_RULES[type][key]
      : undefined;
    if (
      !(attrRule?.allowArray && Array.isArray(value)) &&
      !isPrimitiveAttr(value)
    ) {
      throw new InvalidDocError(
        `attribute "${key}" on ${owner} must be a string of at most ${MAX_ATTR_STRING} characters, a finite number, a boolean or null`,
        child(path, `attrs.${key}`),
      );
    }
    if (attrRule && !attrRule.test(value)) {
      throw new InvalidDocError(
        `attribute "${key}" on ${owner} ${attrRule.reason}`,
        child(path, `attrs.${key}`),
      );
    }
  }
  return attrs;
}

function isPrimitiveAttr(value: unknown): boolean {
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  return typeof value === "string" && value.length <= MAX_ATTR_STRING;
}

function child(path: string, key: string): string {
  return path ? `${path}.${key}` : key;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(object: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function withoutControls(value: string): string {
  return value.replace(/[\s\u0000-\u001f\u007f-\u009f]/g, "");
}
