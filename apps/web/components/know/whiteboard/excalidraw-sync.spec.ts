import {
  MAX_CURSOR_BYTES,
  changedElements,
  cursorPayload,
  mergeElements,
  pendingFileIds,
  toCollaborators,
  wins,
  type SyncElement,
} from "./excalidraw-sync"

const el = (
  id: string,
  version = 1,
  extra: Partial<SyncElement> = {}
): SyncElement => ({
  id,
  type: "rectangle",
  version,
  versionNonce: 10,
  isDeleted: false,
  index: "a0",
  ...extra,
})

describe("wins", () => {
  it("prefers the higher version, then the lower versionNonce", () => {
    expect(wins(el("a", 2), el("a", 1))).toBe(true)
    expect(wins(el("a", 1), el("a", 2))).toBe(false)
    expect(
      wins(el("a", 3, { versionNonce: 1 }), el("a", 3, { versionNonce: 9 }))
    ).toBe(true)
    expect(
      wins(el("a", 3, { versionNonce: 9 }), el("a", 3, { versionNonce: 1 }))
    ).toBe(false)
    // Identical: nothing to replace.
    expect(wins(el("a", 3), el("a", 3))).toBe(false)
  })
})

describe("changedElements", () => {
  it("writes only new elements and the ones whose local copy wins", () => {
    const shared = new Map([
      ["same", el("same", 2)],
      ["older", el("older", 1)],
      ["newer", el("newer", 5)],
    ])
    const out = changedElements(
      [el("same", 2), el("older", 2), el("newer", 4), el("fresh")],
      shared
    )
    expect(out.map((e) => e.id)).toEqual(["older", "fresh"])
  })

  it("writes a deletion as a tombstone with its higher version", () => {
    const shared = new Map([["a", el("a", 1)]])
    const out = changedElements([el("a", 2, { isDeleted: true })], shared)
    expect(out).toEqual([el("a", 2, { isDeleted: true })])
  })

  it("clones what it writes, never the live Excalidraw object", () => {
    const live = el("a")
    const [written] = changedElements([live], new Map())
    expect(written).toEqual(live)
    expect(written).not.toBe(live)
  })
})

describe("mergeElements", () => {
  it("merges concurrent edits of different elements, ordered by index", () => {
    const local = [el("a", 1, { index: "a1" }), el("b", 1, { index: "a3" })]
    const remote = [el("c", 1, { index: "a2" }), el("a", 1, { index: "a1" })]
    expect(mergeElements(local, remote).map((e) => e.id)).toEqual([
      "a",
      "c",
      "b",
    ])
  })

  it("keeps the winner of a version tie the same on every side", () => {
    const x = el("a", 4, { versionNonce: 3, x: 1 } as Partial<SyncElement>)
    const y = el("a", 4, { versionNonce: 8, x: 2 } as Partial<SyncElement>)
    expect(mergeElements([x], [y])[0]).toBe(x)
    expect(mergeElements([y], [x])[0]).toBe(x)
  })

  it("keeps tombstones so a stale copy cannot bring an element back", () => {
    const deleted = el("a", 3, { isDeleted: true })
    expect(mergeElements([el("a", 2)], [deleted])).toEqual([deleted])
    expect(mergeElements([deleted], [el("a", 2)])).toEqual([deleted])
  })

  it("drops a local element the shared map no longer has once it was synced (a revert)", () => {
    expect(
      mergeElements([el("a"), el("gone")], [el("a")], new Set(["a", "gone"]))
    ).toEqual([el("a")])
  })
})

describe("pendingFileIds", () => {
  it("lists images whose file is not loaded yet, ignoring deleted ones", () => {
    const elements = [
      el("i1", 1, { type: "image", fileId: "f1" }),
      el("i2", 1, { type: "image", fileId: "f2" }),
      el("i3", 1, { type: "image", fileId: "f3", isDeleted: true }),
      el("i4", 1, { type: "image", fileId: "f1" }),
      el("r"),
    ]
    expect(pendingFileIds(elements, new Set(["f2"]))).toEqual(["f1"])
  })
})

describe("cursorPayload", () => {
  it("carries the pointer, the button and the selection", () => {
    expect(
      cursorPayload({ x: 1.234, y: 5, tool: "pointer" }, "down", { a: true })
    ).toEqual({
      pointer: { x: 1.23, y: 5, tool: "pointer" },
      button: "down",
      selectedElementIds: ["a"],
    })
  })

  it("stays under the server's cursor limit with a huge selection", () => {
    const selection = Object.fromEntries(
      Array.from({ length: 500 }, (_, i) => [`element-id-${i}-xxxxxxxx`, true])
    )
    const payload = cursorPayload(
      { x: 1, y: 2, tool: "laser" },
      "up",
      selection
    )
    expect(JSON.stringify(payload).length).toBeLessThan(MAX_CURSOR_BYTES)
    expect(payload.selectedElementIds.length).toBeGreaterThan(0)
  })
})

describe("toCollaborators", () => {
  it("maps awareness states to Excalidraw collaborators, skipping this tab and readers", () => {
    const states = new Map<number, unknown>([
      [1, { user: { userId: "me", name: "Me", color: "#111", mode: "WRITE" } }],
      [
        2,
        {
          user: {
            userId: "u2",
            name: "Ana",
            color: "#f00",
            avatarUrl: null,
            mode: "WRITE",
          },
          cursor: {
            pointer: { x: 1, y: 2, tool: "pointer" },
            button: "up",
            selectedElementIds: ["a"],
          },
        },
      ],
      [3, { user: { userId: "u3", name: "Reader", mode: "READ" } }],
      [4, { garbage: true }],
    ])
    const out = toCollaborators(states, 1)
    expect([...out.keys()]).toEqual(["2"])
    expect(out.get("2")).toEqual({
      id: "u2",
      username: "Ana",
      color: { background: "#f00", stroke: "#f00" },
      pointer: { x: 1, y: 2, tool: "pointer" },
      button: "up",
      selectedElementIds: { a: true },
    })
  })
})
