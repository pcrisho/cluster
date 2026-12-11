/** courseId → the courses it requires first. */
export type Requirements = Map<string, Set<string>>;

/**
 * Explicit prerequisites plus, in every published sequential path (its course ids in order), each
 * earlier course of the path (P5). One rule for both, so locks and cycles are checked once.
 */
export function requirementMap(
  prerequisites: { courseId: string; prerequisiteId: string }[],
  sequentialPaths: string[][],
): Requirements {
  const map: Requirements = new Map();
  const add = (course: string, required: string) => {
    if (course === required) return;
    const set = map.get(course) ?? new Set<string>();
    set.add(required);
    map.set(course, set);
  };
  for (const p of prerequisites) add(p.courseId, p.prerequisiteId);
  for (const path of sequentialPaths)
    path.forEach((course, i) =>
      path.slice(0, i).forEach((r) => add(course, r)),
    );
  return map;
}

/** True when some course requires itself through the chain (P6). */
export function hasCycle(requirements: Requirements): boolean {
  const state = new Map<string, "open" | "done">();
  const visit = (id: string): boolean => {
    if (state.get(id) === "done") return false;
    if (state.get(id) === "open") return true;
    state.set(id, "open");
    for (const next of requirements.get(id) ?? []) if (visit(next)) return true;
    state.set(id, "done");
    return false;
  };
  return [...requirements.keys()].some(visit);
}

/** The requirements that block a learner: ones they can take and have not completed (P2: the rest are ignored). */
export function blockers(
  required: Iterable<string>,
  learnable: Set<string>,
  completed: Set<string>,
): string[] {
  return [...required].filter((id) => learnable.has(id) && !completed.has(id));
}

/**
 * A learner in a path (P9): the courses they can take, how many they completed, and an enrolment-like
 * status for `derivedState` (completed when every available course is, started when any is).
 */
export function pathProgress(
  courseIds: string[],
  available: Set<string>,
  enrollmentOf: Map<string, "IN_PROGRESS" | "COMPLETED">,
) {
  const courses = courseIds.filter((id) => available.has(id));
  const done = courses.filter(
    (id) => enrollmentOf.get(id) === "COMPLETED",
  ).length;
  const status: "COMPLETED" | "IN_PROGRESS" | null =
    courses.length > 0 && done === courses.length
      ? "COMPLETED"
      : courses.some((id) => enrollmentOf.has(id))
        ? "IN_PROGRESS"
        : null;
  return { done, total: courses.length, status };
}
