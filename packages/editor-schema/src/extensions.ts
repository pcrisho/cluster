import { Node, mergeAttributes, type Extensions } from "@tiptap/core";
import {
  Details,
  DetailsContent,
  DetailsSummary,
} from "@tiptap/extension-details";
import { Highlight } from "@tiptap/extension-highlight";
import { TableKit } from "@tiptap/extension-table";
import { StarterKit } from "@tiptap/starter-kit";
import { TaskItem } from "@tiptap/extension-task-item";
import { TaskList } from "@tiptap/extension-task-list";

import { EMBED_PROVIDER_LABELS, parseEmbedUrl } from "./embeds";
import { isEditorTone, type EditorTone } from "./tones";

/**
 * Schema-only node definitions. Views (React node views, upload plugins,
 * suggestion menus) live in the editors that consume this package, which
 * extend these nodes with `.extend()`.
 */

export const ImageNode = Node.create({
  name: "image",

  group: "block",
  inline: false,
  draggable: true,
  selectable: true,
  atom: true,

  addAttributes() {
    return {
      src: {
        default: null,
        parseHTML: (el) => el.getAttribute("src"),
        renderHTML: (attrs) => (attrs.src ? { src: attrs.src } : {}),
      },
      alt: {
        default: null,
        parseHTML: (el) => el.getAttribute("alt"),
        renderHTML: (attrs) => (attrs.alt ? { alt: attrs.alt } : {}),
      },
      title: {
        default: null,
        parseHTML: (el) => el.getAttribute("title"),
        renderHTML: (attrs) => (attrs.title ? { title: attrs.title } : {}),
      },
      width: {
        default: null,
        parseHTML: (el) => {
          const raw = el.getAttribute("data-width");
          if (!raw) return null;
          const parsed = Number.parseInt(raw, 10);
          return Number.isInteger(parsed) && parsed >= 25 && parsed <= 100
            ? parsed
            : null;
        },
        renderHTML: (attrs) =>
          typeof attrs.width === "number"
            ? { "data-width": String(attrs.width) }
            : {},
      },
      caption: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-caption"),
        renderHTML: (attrs) =>
          attrs.caption ? { "data-caption": String(attrs.caption) } : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: "img[src]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["img", mergeAttributes(HTMLAttributes)];
  },
});

export const FileCardNode = Node.create({
  name: "fileCard",

  group: "block",
  atom: true,
  draggable: false,
  selectable: true,
  isolating: true,

  addAttributes() {
    return {
      documentId: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-document-id") ?? "",
        renderHTML: (attrs) =>
          attrs.documentId
            ? { "data-document-id": String(attrs.documentId) }
            : {},
      },
      versionId: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-version-id") ?? "",
        renderHTML: (attrs) =>
          attrs.versionId ? { "data-version-id": String(attrs.versionId) } : {},
      },
      name: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-name") ?? "",
        renderHTML: (attrs) =>
          attrs.name ? { "data-name": String(attrs.name) } : {},
      },
      mimetype: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-mimetype") ?? "",
        renderHTML: (attrs) =>
          attrs.mimetype ? { "data-mimetype": String(attrs.mimetype) } : {},
      },
      size: {
        default: 0,
        parseHTML: (el) => Number(el.getAttribute("data-size") ?? 0),
        renderHTML: (attrs) => ({ "data-size": String(attrs.size ?? 0) }),
      },
      versionNumber: {
        default: 1,
        parseHTML: (el) => Number(el.getAttribute("data-version") ?? 1),
        renderHTML: (attrs) => ({
          "data-version": String(attrs.versionNumber ?? 1),
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-type='file-card']" }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "file-card" }),
    ];
  },
});

const intAttr = (raw: string | null, min: number, max: number) => {
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isInteger(parsed) && parsed >= min && parsed <= max
    ? parsed
    : null;
};

/**
 * An external player or viewer (YouTube, Vimeo, Loom, Figma, Google Drive).
 * Only the original URL is stored; the iframe URL is derived with
 * `parseEmbedUrl` wherever it is shown. Static HTML is a plain link, never an
 * iframe.
 */
export const EmbedNode = Node.create({
  name: "embed",

  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      provider: { default: null, rendered: false },
      url: { default: null, rendered: false },
      caption: { default: null, rendered: false },
      width: { default: null, rendered: false },
      height: { default: null, rendered: false },
    };
  },

  parseHTML() {
    return [
      {
        tag: "div[data-type='embed']",
        getAttrs: (el) => {
          const parsed = parseEmbedUrl(el.getAttribute("data-url"));
          if (!parsed) return false;
          return {
            provider: parsed.provider,
            url: parsed.url,
            caption: el.getAttribute("data-caption")?.slice(0, 500) || null,
            width: intAttr(el.getAttribute("data-width"), 25, 100),
            height: intAttr(el.getAttribute("data-height"), 280, 800),
          };
        },
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const parsed = parseEmbedUrl(node.attrs.url);
    const caption =
      typeof node.attrs.caption === "string" ? node.attrs.caption : "";
    const label =
      caption || (parsed ? EMBED_PROVIDER_LABELS[parsed.provider] : "");
    const data: Record<string, string> = { "data-type": "embed" };
    if (parsed) {
      data["data-provider"] = parsed.provider;
      data["data-url"] = parsed.url;
    }
    if (caption) data["data-caption"] = caption;
    if (typeof node.attrs.width === "number")
      data["data-width"] = String(node.attrs.width);
    if (typeof node.attrs.height === "number")
      data["data-height"] = String(node.attrs.height);
    return [
      "div",
      mergeAttributes(HTMLAttributes, data),
      parsed
        ? [
            "a",
            {
              href: parsed.url,
              target: "_blank",
              rel: "noopener noreferrer",
            },
            label,
          ]
        : ["span", {}, label],
    ];
  },

  renderText({ node }) {
    return typeof node.attrs.url === "string" ? node.attrs.url : "";
  },
});

// Defined with `Node.create`, not `Mention.extend`: the suggestion plugin and
// its `@tiptap/suggestion` dependency belong to the editor, not to the schema.
export const PageMentionNode = Node.create({
  name: "pageMention",

  group: "inline",
  inline: true,
  selectable: false,
  atom: true,

  addAttributes() {
    return {
      id: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-page-id"),
        renderHTML: (attrs) => ({ "data-page-id": attrs.id }),
      },
      label: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-label"),
        renderHTML: (attrs) =>
          attrs.label ? { "data-label": attrs.label } : {},
      },
      spaceId: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-space-id"),
        renderHTML: (attrs) => ({ "data-space-id": attrs.spaceId }),
      },
      spaceName: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-space-name"),
        renderHTML: (attrs) => ({ "data-space-name": attrs.spaceName }),
      },
      archived: {
        default: false,
        parseHTML: (el) => el.getAttribute("data-page-archived") === "true",
        renderHTML: (attrs) => ({
          "data-page-archived": attrs.archived ? "true" : "false",
        }),
      },
      mentionSuggestionChar: {
        default: "@",
        parseHTML: (el) =>
          el.getAttribute("data-mention-suggestion-char") ?? "@",
        renderHTML: (attrs) => ({
          "data-mention-suggestion-char": attrs.mentionSuggestionChar,
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "a.page-mention" }];
  },

  renderText({ node }) {
    const char = node.attrs.mentionSuggestionChar ?? "@";
    return `${char}${node.attrs.label ?? node.attrs.id}`;
  },

  renderHTML({ node, HTMLAttributes }) {
    const label = node.attrs.label ?? node.attrs.id ?? "";
    const href = node.attrs.spaceId
      ? `/know/spaces/${node.attrs.spaceId}/${node.attrs.id}`
      : null;
    return [
      "a",
      {
        ...HTMLAttributes,
        class: `page-mention${node.attrs.archived ? " page-mention-archived" : ""}`,
        href: href ?? "#",
        ...(href ? { "data-page-id": node.attrs.id } : {}),
        rel: "noopener noreferrer",
      },
      label,
    ];
  },
});

/**
 * A whiteboard embedded in a page. It carries a reference and display
 * metadata only; the scene lives in its own record (`know.whiteboard`).
 */
export const WhiteboardNode = Node.create({
  name: "whiteboard",

  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  isolating: true,

  addAttributes() {
    return {
      whiteboardId: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-whiteboard-id") ?? "",
        renderHTML: (attrs) =>
          attrs.whiteboardId
            ? { "data-whiteboard-id": String(attrs.whiteboardId) }
            : {},
      },
      title: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-title") ?? "",
        renderHTML: (attrs) =>
          attrs.title ? { "data-title": String(attrs.title) } : {},
      },
      height: {
        default: 400,
        parseHTML: (el) => Number(el.getAttribute("data-height") ?? 400),
        renderHTML: (attrs) => ({ "data-height": String(attrs.height ?? 400) }),
      },
      previewRevision: {
        default: 0,
        parseHTML: (el) =>
          Number(el.getAttribute("data-preview-revision") ?? 0),
        renderHTML: (attrs) => ({
          "data-preview-revision": String(attrs.previewRevision ?? 0),
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-type='whiteboard']" }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "whiteboard" }),
    ];
  },
});

/**
 * An uploaded video between paragraphs (GROW lessons only: documents are validated without it
 * unless the caller allows videos). `key` is a storage key; the file is read through `/files`.
 */
export const VideoNode = Node.create({
  name: "video",

  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  isolating: true,

  addAttributes() {
    return {
      key: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-key") ?? "",
        renderHTML: (attrs) =>
          attrs.key ? { "data-key": String(attrs.key) } : {},
      },
      name: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-name") ?? "",
        renderHTML: (attrs) =>
          attrs.name ? { "data-name": String(attrs.name) } : {},
      },
      size: {
        default: 0,
        parseHTML: (el) => Number(el.getAttribute("data-size") ?? 0),
        renderHTML: (attrs) => ({ "data-size": String(attrs.size ?? 0) }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-type='video']" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "video" })];
  },
});

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    callout: {
      setCallout: (attrs?: { tone?: EditorTone }) => ReturnType;
      toggleCallout: (attrs?: { tone?: EditorTone }) => ReturnType;
      setCalloutTone: (tone: EditorTone) => ReturnType;
    };
  }
}

export const HighlightMark = Highlight.extend({
  addAttributes() {
    return {
      color: {
        default: "warning",
        parseHTML: (el) => {
          const raw = el.getAttribute("data-highlight");
          return isEditorTone(raw) ? raw : "warning";
        },
        renderHTML: (attrs) => {
          const tone = isEditorTone(attrs.color) ? attrs.color : "warning";
          return { "data-highlight": tone };
        },
      },
    };
  },
}).configure({ multicolor: true });

export const CalloutNode = Node.create({
  name: "callout",

  group: "block",
  content: "block+",
  defining: true,

  addAttributes() {
    return {
      tone: {
        default: "info" satisfies EditorTone,
        parseHTML: (el) => {
          const raw = el.getAttribute("data-tone");
          return isEditorTone(raw) ? raw : "info";
        },
        renderHTML: (attrs) => ({
          "data-tone": isEditorTone(attrs.tone) ? attrs.tone : "info",
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-type='callout']" }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "callout" }),
      0,
    ];
  },

  addCommands() {
    return {
      setCallout:
        (attrs) =>
        ({ commands }) =>
          commands.wrapIn(this.name, {
            tone: isEditorTone(attrs?.tone) ? attrs.tone : "info",
          }),
      toggleCallout:
        (attrs) =>
        ({ commands }) =>
          commands.toggleWrap(this.name, {
            tone: isEditorTone(attrs?.tone) ? attrs.tone : "info",
          }),
      setCalloutTone:
        (tone) =>
        ({ commands }) =>
          isEditorTone(tone)
            ? commands.updateAttributes(this.name, { tone })
            : false,
    };
  },

  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const { selection } = this.editor.state;
        const { empty, $from } = selection;
        if (!empty || $from.parentOffset !== 0) return false;
        if ($from.depth < 2) return false;
        const parent = $from.node($from.depth - 1);
        if (parent.type.name !== this.name) return false;
        if ($from.index($from.depth - 1) !== 0) return false;
        if ($from.parent.textContent.length > 0) return false;
        return this.editor.commands.lift(this.name);
      },
      Enter: () => {
        const { selection } = this.editor.state;
        const { empty, $from } = selection;
        if (!empty || $from.depth < 2) return false;
        const calloutDepth = $from.depth - 1;
        const parent = $from.node(calloutDepth);
        if (parent.type.name !== this.name) return false;
        if ($from.parent.type.name !== "paragraph") return false;
        if ($from.parent.textContent.length > 0) return false;
        const isLastChild = $from.index(calloutDepth) === parent.childCount - 1;
        if (!isLastChild || parent.childCount < 2) return false;
        return this.editor.commands.lift(this.name);
      },
    };
  },
});

export const schemaExtensions: Extensions = [
  StarterKit.configure({
    dropcursor: false,
    gapcursor: false,
    trailingNode: false,
    link: {
      protocols: ["http", "https", "mailto"],
      autolink: false,
      openOnClick: false,
    },
  }),
  TaskList,
  TaskItem,
  HighlightMark,
  CalloutNode,
  Details.configure({ persist: false, openClassName: "is-open" }),
  DetailsSummary,
  DetailsContent,
  TableKit.configure({
    table: { resizable: true, renderWrapper: true, cellMinWidth: 80 },
  }),
  ImageNode,
  FileCardNode,
  EmbedNode,
  PageMentionNode,
  WhiteboardNode,
  VideoNode,
];
