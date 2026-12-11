import { blockers, hasCycle, pathProgress, requirementMap } from "./path-rules";

describe("requirementMap", () => {
  it("merges explicit prerequisites with every earlier course of a sequential path", () => {
    const map = requirementMap(
      [{ courseId: "c", prerequisiteId: "x" }],
      [["a", "b", "c"]],
    );
    expect([...map.get("c")!].sort()).toEqual(["a", "b", "x"]);
    expect([...map.get("b")!]).toEqual(["a"]);
    expect(map.has("a")).toBe(false);
  });

  it("takes the union for a course in several paths", () => {
    const map = requirementMap(
      [],
      [
        ["a", "c"],
        ["b", "c"],
      ],
    );
    expect([...map.get("c")!].sort()).toEqual(["a", "b"]);
  });
});

describe("hasCycle", () => {
  it("finds a cycle across a prerequisite and a path order", () => {
    expect(
      hasCycle(
        requirementMap([{ courseId: "a", prerequisiteId: "b" }], [["a", "b"]]),
      ),
    ).toBe(true);
  });

  it("accepts a chain and a diamond", () => {
    expect(hasCycle(requirementMap([], [["a", "b", "c"]]))).toBe(false);
    expect(
      hasCycle(
        requirementMap(
          [
            { courseId: "d", prerequisiteId: "b" },
            { courseId: "d", prerequisiteId: "c" },
            { courseId: "b", prerequisiteId: "a" },
            { courseId: "c", prerequisiteId: "a" },
          ],
          [],
        ),
      ),
    ).toBe(false);
  });
});

describe("blockers", () => {
  it("ignores requirements the learner cannot take and the completed ones", () => {
    expect(
      blockers(["a", "b", "c"], new Set(["a", "b"]), new Set(["b"])),
    ).toEqual(["a"]);
  });
});

describe("pathProgress", () => {
  const enrolled = new Map<string, "IN_PROGRESS" | "COMPLETED">([
    ["a", "COMPLETED"],
    ["b", "IN_PROGRESS"],
  ]);

  it("counts only the available courses", () => {
    expect(
      pathProgress(["a", "b", "c"], new Set(["a", "b"]), enrolled),
    ).toEqual({
      done: 1,
      total: 2,
      status: "IN_PROGRESS",
    });
  });

  it("is completed when every available course is, and not started when none is", () => {
    expect(pathProgress(["a", "c"], new Set(["a"]), enrolled).status).toBe(
      "COMPLETED",
    );
    expect(pathProgress(["c"], new Set(["c"]), enrolled).status).toBeNull();
    expect(pathProgress([], new Set(), enrolled).status).toBeNull();
  });
});
