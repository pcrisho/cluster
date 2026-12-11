import {
  detectInheritanceChange,
  nearestRestrictedAncestor,
} from "./page-access-move"

const tree = [
  { id: "open", parentId: null, title: "Open", restricted: false },
  {
    id: "open-child",
    parentId: "open",
    title: "Open Child",
    restricted: false,
  },
  { id: "secA", parentId: null, title: "Secret A", restricted: true },
  {
    id: "secA-child",
    parentId: "secA",
    title: "Sec A Child",
    restricted: false,
  },
  {
    id: "secA-sub",
    parentId: "secA-child",
    title: "Sec A Sub",
    restricted: false,
  },
  { id: "secB", parentId: null, title: "Secret B", restricted: true },
]

describe("nearestRestrictedAncestor", () => {
  it("finds the nearest restricted node walking upward", () => {
    expect(nearestRestrictedAncestor(tree, "open-child")).toBeNull()
    expect(nearestRestrictedAncestor(tree, "secA")).toEqual({
      id: "secA",
      title: "Secret A",
    })
    expect(nearestRestrictedAncestor(tree, "secA-sub")).toEqual({
      id: "secA",
      title: "Secret A",
    })
  })
})

describe("detectInheritanceChange", () => {
  it("returns null when parent does not change or both branches are open", () => {
    expect(detectInheritanceChange(tree, "open-child", "open")).toBeNull()
    expect(detectInheritanceChange(tree, "open-child", null)).toBeNull()
    expect(detectInheritanceChange(tree, "secA-sub", "secA")).toBeNull()
  })

  it("detects entering a restricted branch", () => {
    expect(detectInheritanceChange(tree, "open-child", "secA-child")).toEqual({
      kind: "entering",
      ancestor: { id: "secA", title: "Secret A" },
    })
  })

  it("detects leaving a restricted branch", () => {
    expect(detectInheritanceChange(tree, "secA-sub", "open")).toEqual({
      kind: "leaving",
      ancestor: { id: "secA", title: "Secret A" },
    })
  })

  it("detects switching between different restricted branches", () => {
    expect(detectInheritanceChange(tree, "secA-child", "secB")).toEqual({
      kind: "switching",
      from: { id: "secA", title: "Secret A" },
      to: { id: "secB", title: "Secret B" },
    })
  })
})
