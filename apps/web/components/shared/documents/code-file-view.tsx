"use client"

import { useEffect, useRef } from "react"
import { useTranslations } from "next-intl"
import {
  HighlightStyle,
  LanguageDescription,
  syntaxHighlighting,
} from "@codemirror/language"
import { languages } from "@codemirror/language-data"
import { Compartment, EditorState } from "@codemirror/state"
import { EditorView, runScopeHandlers } from "@codemirror/view"
import { tags } from "@lezer/highlight"
import { basicSetup } from "codemirror"

export interface CodeFileViewProps {
  /** The file's name: picks the language and labels the editor. */
  name: string
  /** The starting text; give the component another `key` to load a different one. */
  text: string
  editable: boolean
  onChange?: (text: string) => void
}

/** The colours of the `.hljs-*` rules of globals.css, for the editor's syntax tags. */
const highlight = HighlightStyle.define([
  {
    tag: [tags.comment, tags.meta, tags.quote],
    color: "var(--muted-foreground)",
    fontStyle: "italic",
  },
  {
    tag: [tags.keyword, tags.tagName, tags.standard(tags.name)],
    color: "var(--cat-1)",
  },
  {
    tag: [tags.string, tags.regexp, tags.inserted],
    color: "var(--success-text)",
  },
  {
    tag: [tags.number, tags.bool, tags.null, tags.atom, tags.escape],
    color: "var(--warning-text)",
  },
  {
    tag: [
      tags.typeName,
      tags.className,
      tags.heading,
      tags.function(tags.variableName),
      tags.function(tags.propertyName),
    ],
    color: "var(--info-text)",
  },
  { tag: [tags.propertyName, tags.attributeName], color: "var(--cat-7)" },
  { tag: tags.deleted, color: "var(--danger-text)" },
])

const theme = EditorView.theme({
  "&": {
    height: "100%",
    color: "var(--foreground)",
    backgroundColor: "var(--background)",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-mono), monospace" },
  ".cm-content": { caretColor: "var(--foreground)" },
  ".cm-cursor": { borderLeftColor: "var(--foreground)" },
  ".cm-gutters": {
    color: "var(--muted-foreground)",
    backgroundColor: "var(--muted)",
    borderRight: "1px solid var(--border)",
  },
  ".cm-activeLine, .cm-activeLineGutter": {
    backgroundColor: "color-mix(in oklab, var(--muted) 50%, transparent)",
  },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground":
    {
      backgroundColor: "color-mix(in oklab, var(--primary) 25%, transparent)",
    },
  ".cm-searchMatch, .cm-selectionMatch": {
    backgroundColor: "color-mix(in oklab, var(--warning) 25%, transparent)",
  },
  ".cm-searchMatch-selected": {
    backgroundColor: "color-mix(in oklab, var(--warning) 50%, transparent)",
  },
  ".cm-panels, .cm-tooltip": {
    color: "var(--popover-foreground)",
    backgroundColor: "var(--popover)",
    borderColor: "var(--border)",
  },
  ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--border)" },
  ".cm-textfield": {
    backgroundColor: "var(--background)",
    border: "1px solid var(--input)",
    borderRadius: "var(--radius)",
  },
  ".cm-button": {
    color: "var(--secondary-foreground)",
    backgroundImage: "none",
    backgroundColor: "var(--secondary)",
    border: "1px solid var(--border)",
    borderRadius: "var(--radius)",
  },
  ".cm-panel.cm-search [name=close]": { color: "inherit" },
})

function languageOf(name: string): LanguageDescription | null {
  if (/\.ipynb$/i.test(name))
    return LanguageDescription.matchLanguageName(languages, "json")
  return LanguageDescription.matchFilename(languages, name)
}

/**
 * A text file in CodeMirror. Load it with `next/dynamic`: it is heavy and only the viewer needs it.
 * The text is always drawn as text; nothing in the file runs.
 */
export default function CodeFileView({
  name,
  text,
  editable,
  onChange,
}: CodeFileViewProps) {
  const t = useTranslations("documents.search")
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const mode = useRef(new Compartment())
  const change = useRef(onChange)
  const initial = useRef({ name, text, editable, t })

  useEffect(() => {
    change.current = onChange
  })

  useEffect(() => {
    const { name, text, editable, t } = initial.current
    const language = new Compartment()
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: text,
        extensions: [
          basicSetup,
          theme,
          syntaxHighlighting(highlight),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ "aria-label": name }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) change.current?.(update.state.doc.toString())
          }),
          EditorState.phrases.of({
            Find: t("find"),
            Replace: t("replaceWith"),
            next: t("next"),
            previous: t("previous"),
            all: t("all"),
            "match case": t("matchCase"),
            regexp: t("regexp"),
            "by word": t("byWord"),
            replace: t("replace"),
            "replace all": t("replaceAll"),
            close: t("close"),
            "current match": t("currentMatch"),
            "on line": t("onLine"),
            "replaced $ matches": t("replacedMatches"),
            "replaced match on line $": t("replacedOnLine"),
            "Go to line": t("goToLine"),
            go: t("go"),
          }),
          mode.current.of(modeOf(editable)),
          language.of([]),
        ],
      }),
    })
    view.current = editor
    // Ctrl F must reach this search: the browser's own only sees the lines on screen.
    editor.focus()

    let alive = true
    languageOf(name)
      ?.load()
      .then((support) => {
        if (alive) editor.dispatch({ effects: language.reconfigure(support) })
      })
      // Without its language the file is still readable.
      .catch(() => {})
    return () => {
      alive = false
      editor.destroy()
    }
  }, [])

  useEffect(() => {
    view.current?.dispatch({
      effects: mode.current.reconfigure(modeOf(editable)),
    })
    if (editable) view.current?.focus()
  }, [editable])

  // Escape closes an open search or suggestion list first. The dialog around listens on `document`
  // while the event goes down, so this has to come before, on `window`.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const dialog = host.current?.closest("[role=dialog]") ?? host.current
      if (
        e.key !== "Escape" ||
        !dialog?.contains(e.target as Node) ||
        !host.current?.querySelector(".cm-panel, .cm-tooltip-autocomplete")
      )
        return
      if (runScopeHandlers(view.current!, e, "editor")) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    }
    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [])

  return (
    <div
      ref={host}
      className="min-h-0 shrink grow basis-[70dvh] overflow-hidden rounded-lg border focus-within:border-ring"
    />
  )
}

/** Read-only text can still take the focus, be selected and searched. */
const modeOf = (editable: boolean) => [
  EditorState.readOnly.of(!editable),
  EditorView.editable.of(editable),
  EditorView.contentAttributes.of(editable ? {} : { tabindex: "0" }),
]
