import { contentsSlot, pageUnder, type ContentsRow } from "./contents-gap"

const row = (kind: "page" | "file", id: string, name = id): ContentsRow => ({
  key: `${kind}:${id}`,
  kind,
  id,
  name,
})
const rows = [
  row("page", "p1"),
  row("page", "p2"),
  row("file", "f1", "alpha.pdf"),
  row("file", "f2", "gamma.pdf"),
]

describe("contentsSlot", () => {
  it("keeps a page among the pages", () => {
    expect(contentsSlot(rows, 1, { kind: "page" })).toBe(1)
    expect(contentsSlot(rows, 4, { kind: "page" })).toBe(2)
  })

  it("puts a file at its place by name, wherever the pointer is", () => {
    expect(contentsSlot(rows, 0, { kind: "file", name: "beta.pdf" })).toBe(3)
    expect(contentsSlot(rows, 0, { kind: "file", name: "zeta.pdf" })).toBe(4)
    expect(contentsSlot(rows, 4, { kind: "file", name: "a.pdf" })).toBe(2)
  })
})

describe("pageUnder", () => {
  const boxes = [0, 40, 80, 120].map((top) => ({ top, height: 40 }))
  it("is the page whose middle half holds the pointer, never a file", () => {
    expect(pageUnder(rows, boxes, 20)).toBe("p1")
    expect(pageUnder(rows, boxes, 5)).toBeNull() // top edge: reorder
    expect(pageUnder(rows, boxes, 60)).toBe("p2")
    expect(pageUnder(rows, boxes, 100)).toBeNull() // a file
  })
})
