import { suggestLabels } from "./version-label"

describe("suggestLabels", () => {
  it("starts at v1.0.0 when nothing looks like a version", () => {
    expect(suggestLabels([])).toEqual({ small: null, big: "v1.0.0" })
    expect(suggestLabels([null, "Approved by Legal", "v1 draft"])).toEqual({
      small: null,
      big: "v1.0.0",
    })
  })

  it("follows the highest version, whatever the order", () => {
    expect(suggestLabels(["v1.0.9", "v1.0.10", null, "v1.0.2"])).toEqual({
      small: "v1.0.11",
      big: "v2.0.0",
    })
  })

  it("reads the names versions had before labels", () => {
    expect(suggestLabels(["v3", "v2", "v1"])).toEqual({
      small: "v3.0.1",
      big: "v4.0.0",
    })
    expect(suggestLabels(["2.4"])).toEqual({ small: "v2.4.1", big: "v3.0.0" })
  })
})
