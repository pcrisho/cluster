"use client"

import {
  exportToBlob,
  exportToSvg,
  serializeAsJSON,
} from "@excalidraw/excalidraw"
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types"

/** The live scene of a canvas, as the export functions take it (read it before the canvas closes). */
export function sceneOf(api: ExcalidrawImperativeAPI) {
  return {
    elements: api.getSceneElements(),
    appState: api.getAppState(),
    files: api.getFiles(),
  }
}

export type WhiteboardScene = ReturnType<typeof sceneOf>

async function svgText(scene: WhiteboardScene, dark: boolean) {
  const { elements, appState, files } = scene
  const svg = await exportToSvg({
    elements,
    appState: {
      ...appState,
      exportBackground: false,
      exportWithDarkMode: dark,
    },
    files,
    exportPadding: 16,
    // Keeps strict production CSP free of 'wasm-unsafe-eval' (Excalidraw font subsetting uses Emscripten WASM).
    skipInliningFonts: true,
  })
  return new XMLSerializer().serializeToString(svg)
}

/** Light and dark previews of a board, for the block of the page that embeds it. */
export async function previewSvgs(scene: WhiteboardScene) {
  const [lightSvg, darkSvg] = await Promise.all([
    svgText(scene, false),
    svgText(scene, true),
  ])
  return { lightSvg, darkSvg }
}

function download(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

export type WhiteboardExportFormat = "png" | "svg" | "excalidraw"

/** Downloads the board as an image or as an `.excalidraw` file (which opens in Excalidraw). */
export async function exportWhiteboard(
  api: ExcalidrawImperativeAPI,
  format: WhiteboardExportFormat,
  basename: string,
  dark: boolean
) {
  const scene = sceneOf(api)
  const { elements, appState, files } = scene
  if (format === "excalidraw") {
    const json = serializeAsJSON(elements, appState, files, "local")
    download(
      `${basename}.excalidraw`,
      new Blob([json], { type: "application/json" })
    )
    return
  }
  if (format === "svg") {
    download(
      `${basename}.svg`,
      new Blob([await svgText(scene, dark)], { type: "image/svg+xml" })
    )
    return
  }
  const png = await exportToBlob({
    elements,
    appState: { ...appState, exportWithDarkMode: dark },
    files,
    mimeType: "image/png",
    exportPadding: 16,
  })
  download(`${basename}.png`, png)
}
