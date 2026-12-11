import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  WHITEBOARD_DEFAULT_HEIGHT,
  WHITEBOARD_MAX_HEIGHT,
  WHITEBOARD_MIN_HEIGHT,
  blockState,
  clampWhiteboardHeight,
  normalizeWhiteboardTitle,
} from "./whiteboard-block"

describe("whiteboard block", () => {
  it("shows the empty state until a preview exists", () => {
    expect(blockState({ whiteboardId: "b", previewRevision: 0 }, true)).toEqual(
      { kind: "empty", canEdit: true }
    )
    expect(blockState({ whiteboardId: "b", previewRevision: 3 }, true)).toEqual(
      { kind: "preview", canEdit: true, revision: 3 }
    )
  })

  it("offers editing only to editors (readers get View)", () => {
    expect(
      blockState({ whiteboardId: "b", previewRevision: 3 }, false)
    ).toEqual({ kind: "preview", canEdit: false, revision: 3 })
  })

  it("renders nothing for a block without a board", () => {
    expect(blockState({ whiteboardId: "" }, true)).toEqual({ kind: "missing" })
  })

  it("clamps height to 240..720 px and falls back to default for non-finite values", () => {
    expect(clampWhiteboardHeight(100)).toBe(WHITEBOARD_MIN_HEIGHT)
    expect(clampWhiteboardHeight(999)).toBe(WHITEBOARD_MAX_HEIGHT)
    expect(clampWhiteboardHeight(420.4)).toBe(420)
    expect(clampWhiteboardHeight(Number.NaN)).toBe(WHITEBOARD_DEFAULT_HEIGHT)
  })

  it("trims and caps inline whiteboard titles at 200 characters", () => {
    expect(normalizeWhiteboardTitle("  Architecture  ")).toBe("Architecture")
    expect(normalizeWhiteboardTitle("a".repeat(250)).length).toBe(200)
  })

  it("never pulls Excalidraw into a page that only shows previews", () => {
    // The block, its modal and the paste guard load with every page; the canvas loads on demand.
    for (const file of [
      "whiteboard-block-view.tsx",
      "whiteboard-modal.tsx",
      "whiteboard-extension.ts",
      "whiteboard-canvas.tsx",
    ]) {
      const source = readFileSync(join(__dirname, file), "utf8")
      expect(source).not.toMatch(
        /^import [^t].*from "@excalidraw\/excalidraw"/m
      )
    }
    expect(
      readFileSync(join(__dirname, "whiteboard-canvas.tsx"), "utf8")
    ).toMatch(/import\("\.\/excalidraw-collab-canvas"\)/)
  })
})
