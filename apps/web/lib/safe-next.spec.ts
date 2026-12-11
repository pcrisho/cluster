import { safeNext, uuidParam } from "./safe-next"

describe("safeNext", () => {
  it("keeps a path of this app with its query and hash", () => {
    expect(safeNext("/c/abc?x=1#top")).toBe("/c/abc?x=1#top")
    expect(safeNext("/grow")).toBe("/grow")
  })

  it("refuses anything that could leave the app", () => {
    for (const value of [
      null,
      "",
      "grow",
      "//evil.example",
      "/\\evil.example",
      "/\t/evil.example",
      "/\n/evil.example",
      "https://evil.example",
      "javascript:alert(1)",
    ])
      expect(safeNext(value)).toBeNull()
  })
})

describe("uuidParam", () => {
  it("accepts only UUIDs", () => {
    expect(uuidParam("0b8a9c1e-2f3d-4a5b-8c6d-7e8f9a0b1c2d")).toBe(
      "0b8a9c1e-2f3d-4a5b-8c6d-7e8f9a0b1c2d"
    )
    expect(uuidParam("../settings")).toBeNull()
    expect(uuidParam(null)).toBeNull()
  })
})
