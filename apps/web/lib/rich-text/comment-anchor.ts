import type { JSONContent } from "@tiptap/core"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import type { Editor } from "@tiptap/react"
import {
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
} from "@tiptap/y-tiptap"
import * as Y from "yjs"

export const MAX_ANCHOR_QUOTE = 1000
export const MAX_ANCHOR_CONTEXT = 64

export interface CommentAnchor {
  quote: string
  prefix: string | null
  suffix: string | null
  relStart: string | null
  relEnd: string | null
}

export interface CapturedAnchor {
  quote: string
  prefix?: string
  suffix?: string
  relStart?: string
  relEnd?: string
}

export interface TextRange {
  from: number
  to: number
}

interface TextRun {
  textStart: number
  pmPos: number
  length: number
}

/**
 * Flattens a ProseMirror document into plain text while preserving an exact map back
 * to ProseMirror positions for every character offset.
 */
export function buildDocTextMap(doc: ProseMirrorNode): {
  text: string
  posAt: (offset: number, bias?: "start" | "end") => number | null
} {
  const parts: string[] = []
  const runs: TextRun[] = []
  let cursor = 0
  let firstBlock = true

  doc.descendants((node, pos) => {
    if (node.isTextblock) {
      if (!firstBlock) {
        parts.push("\n")
        cursor += 1
      }
      firstBlock = false
    }
    if (node.isText && node.text) {
      runs.push({ textStart: cursor, pmPos: pos, length: node.text.length })
      parts.push(node.text)
      cursor += node.text.length
    }
  })

  const text = parts.join("")

  const posAt = (
    offset: number,
    bias: "start" | "end" = "start"
  ): number | null => {
    if (runs.length === 0) return null
    for (const run of runs) {
      const end = run.textStart + run.length
      if (bias === "start" && offset >= run.textStart && offset < end) {
        return run.pmPos + (offset - run.textStart)
      }
      if (bias === "end" && offset > run.textStart && offset <= end) {
        return run.pmPos + (offset - run.textStart)
      }
    }
    if (bias === "start") {
      const next = runs.find((r) => r.textStart >= offset)
      return next ? next.pmPos : null
    }
    for (let i = runs.length - 1; i >= 0; i--) {
      const r = runs[i]
      if (r.textStart + r.length <= offset) {
        return r.pmPos + r.length
      }
    }
    return null
  }

  return { text, posAt }
}

/**
 * Finds the best character offset `[start, end]` of `quote` inside `fullText`,
 * disambiguating duplicate occurrences with `prefix` and `suffix`.
 */
export function findQuoteOffset(
  fullText: string,
  quote: string,
  prefix?: string | null,
  suffix?: string | null
): { start: number; end: number } | null {
  const needle = quote.trim()
  if (!needle || !fullText) return null

  const findAll = (haystack: string, target: string): number[] => {
    const hits: number[] = []
    let from = 0
    while (from <= haystack.length - target.length) {
      const idx = haystack.indexOf(target, from)
      if (idx === -1) break
      hits.push(idx)
      from = idx + 1
    }
    return hits
  }

  let hits = findAll(fullText, needle)
  if (hits.length === 0) {
    hits = findAll(fullText.toLowerCase(), needle.toLowerCase())
  }
  if (hits.length === 0) return null
  if (hits.length === 1) {
    return { start: hits[0], end: hits[0] + needle.length }
  }

  const pre = (prefix ?? "").toLowerCase()
  const suf = (suffix ?? "").toLowerCase()
  let bestIdx = hits[0]
  let bestScore = -1

  for (const idx of hits) {
    let score = 0
    if (pre) {
      const left = fullText
        .slice(Math.max(0, idx - pre.length), idx)
        .toLowerCase()
      let matched = 0
      while (
        matched < left.length &&
        matched < pre.length &&
        left[left.length - 1 - matched] === pre[pre.length - 1 - matched]
      ) {
        matched++
      }
      score += matched
    }
    if (suf) {
      const rightStart = idx + needle.length
      const right = fullText
        .slice(rightStart, rightStart + suf.length)
        .toLowerCase()
      let matched = 0
      while (
        matched < right.length &&
        matched < suf.length &&
        right[matched] === suf[matched]
      ) {
        matched++
      }
      score += matched
    }
    if (score > bestScore) {
      bestScore = score
      bestIdx = idx
    }
  }

  return { start: bestIdx, end: bestIdx + needle.length }
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = ""
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i])
  }
  return btoa(bin)
}

function base64ToBytes(encoded: string): Uint8Array | null {
  try {
    const bin = atob(encoded)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i)
    }
    return out
  } catch {
    return null
  }
}

/** Captures quote + surrounding context (+ Yjs RelativePositions when collab is mounted) from the active selection. */
export function captureAnchorFromEditor(editor: Editor): CapturedAnchor | null {
  const { state } = editor
  const { from, to, empty } = state.selection
  if (empty || from >= to) return null

  const rawQuote = state.doc.textBetween(from, to, "\n", " ")
  const quote = rawQuote.trim().slice(0, MAX_ANCHOR_QUOTE)
  if (!quote) return null

  const prefixRaw = state.doc.textBetween(
    Math.max(0, from - MAX_ANCHOR_CONTEXT),
    from,
    "\n",
    " "
  )
  const suffixRaw = state.doc.textBetween(
    to,
    Math.min(state.doc.content.size, to + MAX_ANCHOR_CONTEXT),
    "\n",
    " "
  )

  const anchor: CapturedAnchor = {
    quote,
    ...(prefixRaw ? { prefix: prefixRaw.slice(-MAX_ANCHOR_CONTEXT) } : {}),
    ...(suffixRaw ? { suffix: suffixRaw.slice(0, MAX_ANCHOR_CONTEXT) } : {}),
  }

  try {
    const ystate = ySyncPluginKey.getState(state)
    if (ystate?.type && ystate.binding?.mapping) {
      const relStart = absolutePositionToRelativePosition(
        from,
        ystate.type,
        ystate.binding.mapping
      )
      const relEnd = absolutePositionToRelativePosition(
        to,
        ystate.type,
        ystate.binding.mapping
      )
      anchor.relStart = bytesToBase64(Y.encodeRelativePosition(relStart))
      anchor.relEnd = bytesToBase64(Y.encodeRelativePosition(relEnd))
    }
  } catch {
    // RelativePosition is best-effort; quote + prefix/suffix still anchors accurately.
  }

  return anchor
}

interface YSyncSnapshot {
  doc?: Y.Doc
  type?: Y.XmlFragment
  binding?: { mapping: Map<unknown, unknown> }
}

/**
 * Resolves a stored comment anchor to a ProseMirror `[from, to]` range in the current doc.
 * Priority: Yjs RelativePosition (when live) -> contextual text-quote match -> null (orphaned).
 */
export function resolveAnchorInDoc(
  doc: ProseMirrorNode,
  anchor: CommentAnchor,
  ySyncState?: YSyncSnapshot | null
): TextRange | null {
  if (
    ySyncState?.doc &&
    ySyncState.type &&
    ySyncState.binding?.mapping &&
    anchor.relStart &&
    anchor.relEnd
  ) {
    try {
      const startBytes = base64ToBytes(anchor.relStart)
      const endBytes = base64ToBytes(anchor.relEnd)
      if (startBytes && endBytes) {
        const relStart = Y.decodeRelativePosition(startBytes)
        const relEnd = Y.decodeRelativePosition(endBytes)
        const from = relativePositionToAbsolutePosition(
          ySyncState.doc,
          ySyncState.type,
          relStart,
          ySyncState.binding.mapping as never
        )
        const to = relativePositionToAbsolutePosition(
          ySyncState.doc,
          ySyncState.type,
          relEnd,
          ySyncState.binding.mapping as never
        )
        if (
          from !== null &&
          to !== null &&
          from >= 0 &&
          from < to &&
          to <= doc.content.size
        ) {
          const textNow = doc.textBetween(from, to, "\n", " ").trim()
          if (textNow.length > 0) {
            return { from, to }
          }
        }
      }
    } catch {
      // Fall through to text-quote resolution.
    }
  }

  const { text, posAt } = buildDocTextMap(doc)
  const hit = findQuoteOffset(text, anchor.quote, anchor.prefix, anchor.suffix)
  if (!hit) return null
  const from = posAt(hit.start, "start")
  const to = posAt(hit.end, "end")
  if (from === null || to === null || from >= to) return null
  return { from, to }
}

const MENTION_TOKEN_RE = /@\[([^\]\n]{1,120})\]\(([0-9a-fA-F-]{36})\)/g

export type CommentBodySegment =
  | { type: "text"; value: string }
  | { type: "mention"; name: string; userId: string }

/** Splits a comment body containing `@[Full Name](uuid)` tokens into safe React segments (no HTML). */
export function parseCommentBody(body: string): CommentBodySegment[] {
  const segments: CommentBodySegment[] = []
  let lastIndex = 0
  for (const match of body.matchAll(MENTION_TOKEN_RE)) {
    const idx = match.index ?? 0
    if (idx > lastIndex) {
      segments.push({ type: "text", value: body.slice(lastIndex, idx) })
    }
    segments.push({
      type: "mention",
      name: match[1],
      userId: match[2],
    })
    lastIndex = idx + match[0].length
  }
  if (lastIndex < body.length) {
    segments.push({ type: "text", value: body.slice(lastIndex) })
  }
  return segments
}

/** Extracts unique mentioned user UUIDs from `@[Name](uuid)` tokens in a comment body. */
export function extractMentionIds(body: string): string[] {
  const ids = new Set<string>()
  for (const match of body.matchAll(MENTION_TOKEN_RE)) {
    ids.add(match[2])
  }
  return [...ids]
}

/**
 * Converts a stored comment body (`@[Name](uuid)` + newlines) into a minimal Tiptap JSON doc
 * with atomic `userMention` nodes so the composer displays mentions as chips while editing.
 */
export function commentBodyToTiptapDoc(body: string): JSONContent {
  if (!body) {
    return { type: "doc", content: [{ type: "paragraph" }] }
  }

  const lines = body.split("\n")
  const paragraphs: JSONContent[] = lines.map((line) => {
    if (!line) return { type: "paragraph" }
    const content: JSONContent[] = []
    for (const seg of parseCommentBody(line)) {
      if (seg.type === "mention") {
        content.push({
          type: "userMention",
          attrs: { id: seg.userId, label: seg.name },
        })
      } else if (seg.value.length > 0) {
        content.push({ type: "text", text: seg.value })
      }
    }
    return content.length > 0
      ? { type: "paragraph", content }
      : { type: "paragraph" }
  })

  return { type: "doc", content: paragraphs }
}

/**
 * Serializes a comment composer Tiptap JSON doc back into the wire format (`@[Name](uuid)`)
 * and extracts unique mentioned user IDs.
 */
export function tiptapJsonToCommentBody(doc: JSONContent): {
  body: string
  mentionUserIds: string[]
} {
  const blocks = doc.content ?? []
  const lines = blocks.map((block) => {
    const parts: string[] = []
    for (const child of block.content ?? []) {
      if (child.type === "text" && child.text) {
        parts.push(child.text)
      } else if (child.type === "hardBreak") {
        parts.push("\n")
      } else if (child.type === "userMention") {
        const id = typeof child.attrs?.id === "string" ? child.attrs.id : ""
        const label =
          typeof child.attrs?.label === "string" ? child.attrs.label : ""
        if (id && label) {
          parts.push(`@[${label}](${id})`)
        }
      }
    }
    return parts.join("")
  })
  const body = lines.join("\n")
  return { body, mentionUserIds: extractMentionIds(body) }
}
