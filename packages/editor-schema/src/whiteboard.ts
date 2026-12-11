/**
 * The persisted shape of an Excalidraw scene. Elements are kept as Excalidraw
 * writes them (only the fields the server relies on are checked); images never
 * travel inline: `files` holds metadata and the bytes live in storage.
 */
export const WHITEBOARD_SCHEMA_VERSION = 1;
export const MAX_WHITEBOARD_ELEMENTS = 5000;

export interface WhiteboardElement {
  id: string;
  type: string;
  version: number;
  versionNonce?: number;
  isDeleted?: boolean;
  index?: string | null;
  text?: string;
  fileId?: string | null;
  [key: string]: unknown;
}

export interface WhiteboardFileMeta {
  id: string;
  mimeType: string;
  created?: number;
}

export interface WhiteboardScene {
  schemaVersion: typeof WHITEBOARD_SCHEMA_VERSION;
  elements: WhiteboardElement[];
  files: Record<string, WhiteboardFileMeta>;
}

export const EMPTY_WHITEBOARD_SCENE: WhiteboardScene = {
  schemaVersion: WHITEBOARD_SCHEMA_VERSION,
  elements: [],
  files: {},
};

export class InvalidWhiteboardError extends Error {
  constructor(reason: string) {
    super(`Invalid whiteboard: ${reason}`);
    this.name = "InvalidWhiteboardError";
  }
}

const MAX_ID = 100;
const MAX_DEPTH = 20;

/** Throws `InvalidWhiteboardError` unless `value` is a scene the server may store. */
export function assertValidWhiteboardScene(
  value: unknown,
): asserts value is WhiteboardScene {
  if (!isRecord(value))
    throw new InvalidWhiteboardError("scene must be an object");
  if (value.schemaVersion !== WHITEBOARD_SCHEMA_VERSION) {
    throw new InvalidWhiteboardError(
      `schemaVersion must be ${WHITEBOARD_SCHEMA_VERSION}`,
    );
  }
  rejectDataUrls(value, "scene", 0);
  const { elements, files } = value;
  if (!Array.isArray(elements)) {
    throw new InvalidWhiteboardError("elements must be an array");
  }
  if (elements.length > MAX_WHITEBOARD_ELEMENTS) {
    throw new InvalidWhiteboardError(
      `elements exceed ${MAX_WHITEBOARD_ELEMENTS}`,
    );
  }
  const ids = new Set<string>();
  elements.forEach((element, i) => {
    if (!isRecord(element) || !isId(element.id)) {
      throw new InvalidWhiteboardError(
        `elements[${i}].id must be a short string`,
      );
    }
    if (typeof element.type !== "string") {
      throw new InvalidWhiteboardError(`elements[${i}].type must be a string`);
    }
    if (!Number.isInteger(element.version)) {
      throw new InvalidWhiteboardError(
        `elements[${i}].version must be an integer`,
      );
    }
    if (ids.has(element.id)) {
      throw new InvalidWhiteboardError(`duplicate element id "${element.id}"`);
    }
    ids.add(element.id);
  });
  if (!isRecord(files))
    throw new InvalidWhiteboardError("files must be an object");
  for (const [key, meta] of Object.entries(files)) {
    if (
      !isId(key) ||
      !isRecord(meta) ||
      meta.id !== key ||
      typeof meta.mimeType !== "string"
    ) {
      throw new InvalidWhiteboardError(
        `files["${key}"] must be { id, mimeType }`,
      );
    }
  }
}

/** Plain text written on a whiteboard (live text elements), used as its search index. */
export function extractWhiteboardText(scene: unknown): string {
  if (!isRecord(scene) || !Array.isArray(scene.elements)) return "";
  return scene.elements
    .filter(
      (e): e is WhiteboardElement =>
        isRecord(e) &&
        e.type === "text" &&
        !e.isDeleted &&
        typeof e.text === "string",
    )
    .map((e) => (e.text as string).replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" ");
}

/** Ids of the whiteboards embedded in a rich-text document. */
export function collectWhiteboardIds(doc: unknown): Set<string> {
  const ids = new Set<string>();
  const walk = (node: unknown): void => {
    if (!isRecord(node)) return;
    const attrs = node.attrs as { whiteboardId?: unknown } | undefined;
    if (
      node.type === "whiteboard" &&
      typeof attrs?.whiteboardId === "string" &&
      attrs.whiteboardId
    )
      ids.add(attrs.whiteboardId);
    if (Array.isArray(node.content)) node.content.forEach(walk);
  };
  walk(doc);
  return ids;
}

function rejectDataUrls(value: unknown, path: string, depth: number): void {
  if (depth > MAX_DEPTH)
    throw new InvalidWhiteboardError(`${path} is nested too deep`);
  if (Array.isArray(value)) {
    value.forEach((v, i) => rejectDataUrls(v, `${path}[${i}]`, depth + 1));
  } else if (isRecord(value)) {
    for (const [key, v] of Object.entries(value)) {
      if (key === "dataURL") {
        throw new InvalidWhiteboardError(`${path}.dataURL is not allowed`);
      }
      rejectDataUrls(v, `${path}.${key}`, depth + 1);
    }
  }
}

const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= MAX_ID;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
