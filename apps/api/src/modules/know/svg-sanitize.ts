import { SaxesParser } from "saxes";

/** Preview SVGs exported by Excalidraw; anything bigger is refused. */
export const MAX_PREVIEW_SVG_BYTES = 2 * 1024 * 1024;

export class InvalidSvgError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidSvgError";
  }
}

// What Excalidraw's exportToSvg writes; anything else (script, foreignObject, animate, …) is dropped with its subtree.
const ELEMENTS = new Set([
  "svg",
  "a",
  "g",
  "defs",
  "style",
  "symbol",
  "use",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "image",
  "clipPath",
  "mask",
  "pattern",
  "marker",
  "linearGradient",
  "radialGradient",
  "stop",
  "filter",
  "feGaussianBlur",
  "feOffset",
  "feBlend",
  "feColorMatrix",
  "feFlood",
  "feComposite",
  "feMerge",
  "feMergeNode",
  "title",
  "desc",
]);
const SAFE_HREF =
  /^(#[\w-]+|data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=\s]*)$/;
// url(...) may only point inside the document or at an embedded font or raster image.
const URL_REF = /url\(\s*(['"]?)([^'")]*)\1\s*\)/gi;
const SAFE_URL =
  /^(#[\w-]+|data:(font\/[\w.+-]+|application\/(font-[\w.+-]+|x-font-[\w.+-]+)|image\/(png|jpeg|webp|gif));base64,[A-Za-z0-9+/=\s]*)$/;

const stripControls = (value: string) =>
  value.replace(/[\s\u0000-\u001f\u007f-\u009f]/g, "");

function safeCss(css: string): boolean {
  const flat = stripControls(css).toLowerCase();
  if (/javascript:|expression\(|@import|behavior:|-moz-binding/.test(flat))
    return false;
  for (const match of css.matchAll(URL_REF))
    if (!SAFE_URL.test(match[2].trim())) return false;
  return true;
}

function safeAttribute(name: string, value: string): boolean {
  const lower = name.toLowerCase();
  if (lower.startsWith("on")) return false;
  if (lower === "href" || lower === "xlink:href")
    return SAFE_HREF.test(value.trim());
  if (/javascript:|vbscript:|data:text/i.test(stripControls(value)))
    return false;
  if (lower === "style" || value.includes("url(")) return safeCss(value);
  return true;
}

const escapeText = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s: string) => escapeText(s).replace(/"/g, "&quot;");

/**
 * Parses `input` as strict XML and writes back only allowlisted SVG elements and attributes:
 * no scripts, event handlers, foreign content or external references. A document that does not
 * parse, or whose root is not `<svg>`, is refused rather than repaired.
 */
export function sanitizeSvg(input: string): string {
  if (Buffer.byteLength(input) > MAX_PREVIEW_SVG_BYTES)
    throw new InvalidSvgError("preview is too large");
  const parser = new SaxesParser();
  const out: string[] = [];
  const stack: { name: string; kept: boolean }[] = [];
  let skipDepth = 0;
  let sawRoot = false;
  let styleText: string[] | null = null;

  const append = (text: string) => {
    if (skipDepth > 0) return;
    if (styleText) styleText.push(text);
    else out.push(escapeText(text));
  };

  parser.on("doctype", () => {
    throw new InvalidSvgError("doctype is not allowed");
  });
  parser.on("opentag", (tag) => {
    if (!sawRoot) {
      if (tag.name !== "svg") throw new InvalidSvgError("root must be <svg>");
      sawRoot = true;
    }
    const kept = skipDepth === 0 && ELEMENTS.has(tag.name);
    stack.push({ name: tag.name, kept });
    if (!kept) {
      skipDepth++;
      return;
    }
    const attrs = Object.entries(tag.attributes as Record<string, string>)
      .filter(([name, value]) => safeAttribute(name, value))
      .map(([name, value]) => ` ${name}="${escapeAttr(value)}"`)
      .join("");
    out.push(`<${tag.name}${attrs}>`);
    if (tag.name === "style") styleText = [];
  });
  parser.on("closetag", () => {
    const top = stack.pop()!;
    if (!top.kept) {
      skipDepth--;
      return;
    }
    if (top.name === "style" && styleText) {
      const css = styleText.join("");
      styleText = null;
      if (safeCss(css)) out.push(escapeText(css));
    }
    out.push(`</${top.name}>`);
  });
  parser.on("text", append);
  parser.on("cdata", append);
  parser.on("error", (error) => {
    throw new InvalidSvgError(error.message);
  });

  try {
    parser.write(input).close();
  } catch (error) {
    if (error instanceof InvalidSvgError) throw error;
    throw new InvalidSvgError((error as Error).message);
  }
  if (!sawRoot) throw new InvalidSvgError("root must be <svg>");
  return out.join("");
}
