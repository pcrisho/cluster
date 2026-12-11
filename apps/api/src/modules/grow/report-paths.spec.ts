import { pathRows, type PathMember } from "./report-paths";

const member = (
  userId: string,
  orgNodeId: string | null = null,
): PathMember => ({
  userId,
  orgNodeId,
  positionId: null,
  name: userId,
  email: `${userId}@x.com`,
  assignmentChangedAt: null,
});

const assignment = (over: object) => ({
  userId: null,
  orgNodeId: null,
  positionId: null,
  mandatory: true,
  dueAt: new Date("2026-12-01T00:00:00Z"),
  dueInDays: null,
  createdAt: new Date("2026-11-01T00:00:00Z"),
  ...over,
});

describe("pathRows", () => {
  const parentOf = new Map<string, string | null>([["area", null]]);
  const path = {
    id: "p",
    title: "Onboarding",
    assignments: [assignment({ orgNodeId: "area" })],
    courseIds: ["c1", "c2"],
  };

  it("aggregates the course rows of each person the path reaches", () => {
    const rows = pathRows(
      [path],
      [member("ana", "area"), member("bob")],
      [
        { userId: "ana", courseId: "c1", state: "COMPLETED", started: true },
        { userId: "ana", courseId: "c2", state: "OVERDUE", started: false },
      ],
      parentOf,
      "UTC",
      "2026-12-10",
    );
    expect(rows).toEqual([
      expect.objectContaining({
        userId: "ana",
        pathId: "p",
        progress: { done: 1, total: 2 },
        dueAt: "2026-12-01",
        state: "OVERDUE",
      }),
    ]);
  });

  it("is completed when every course is, and skips voluntary assignments", () => {
    const done = pathRows(
      [
        path,
        {
          ...path,
          id: "q",
          assignments: [assignment({ userId: "ana", mandatory: false })],
        },
      ],
      [member("ana", "area")],
      [
        { userId: "ana", courseId: "c1", state: "COMPLETED", started: true },
        { userId: "ana", courseId: "c2", state: "COMPLETED", started: true },
      ],
      parentOf,
      "UTC",
      "2026-12-10",
    );
    expect(done.map((r) => [r.pathId, r.state])).toEqual([["p", "COMPLETED"]]);
  });
});
