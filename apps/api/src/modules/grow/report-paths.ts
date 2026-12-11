import {
  derivedState,
  effectiveDue,
  reaches,
  type AssignmentTarget,
  type DerivedState,
  type Member,
} from "./assignment-resolution";
import type { DateOnly } from "./due-date";

export interface PathMember extends Member {
  name: string;
  email: string;
  assignmentChangedAt: Date | null;
}

/** What a path row needs of a course row of the compliance report. */
export interface CourseRowState {
  userId: string;
  courseId: string;
  state: DerivedState;
  started: boolean;
}

/**
 * One row per (member, published path a mandatory path assignment reaches them with): its published
 * courses completed out of the total, and the path's own due date (P3, P8, P9). Built from the course
 * rows, so a path agrees with its courses.
 */
export function pathRows(
  paths: {
    id: string;
    title: string;
    assignments: AssignmentTarget[];
    courseIds: string[];
  }[],
  members: PathMember[],
  courseRows: CourseRowState[],
  parentOf: Map<string, string | null>,
  timeZone: string,
  today: DateOnly,
) {
  const rowOf = new Map(
    courseRows.map((r) => [`${r.courseId}:${r.userId}`, r]),
  );
  return paths.flatMap((path) =>
    members.flatMap((m) => {
      const due = effectiveDue(
        path.assignments.filter((a) => reaches(a, m, parentOf)),
        m.assignmentChangedAt,
        timeZone,
      );
      if (!due.mandatory) return [];
      const rows = path.courseIds.map((id) => rowOf.get(`${id}:${m.userId}`));
      const done = rows.filter((r) => r?.state === "COMPLETED").length;
      const total = path.courseIds.length;
      return [
        {
          userId: m.userId,
          name: m.name,
          email: m.email,
          pathId: path.id,
          pathTitle: path.title,
          dueAt: due.dueAt,
          progress: { done, total },
          state: derivedState({
            enrollment:
              total > 0 && done === total
                ? "COMPLETED"
                : rows.some((r) => r?.started)
                  ? "IN_PROGRESS"
                  : null,
            dueAt: due.dueAt,
            today,
          }),
        },
      ];
    }),
  );
}
