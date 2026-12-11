import {
  CourseStatus,
  ModuleKey,
  type Course,
  type InstanceSettings,
  type Organization,
  type Prisma,
} from "@prisma/client";

type OrgSwitches = Pick<
  Organization,
  "isActive" | "enabledModules" | "publicCoursesEnabled"
>;
type InstanceSwitches = Pick<
  InstanceSettings,
  "availableModules" | "publicCoursesAllowed"
>;

/** The organization may show public pages and its public logo (docs/specs/grow/public-courses E5). */
export function publicSwitchesOn(
  org: OrgSwitches,
  settings: InstanceSwitches,
): boolean {
  return (
    settings.publicCoursesAllowed &&
    settings.availableModules.includes(ModuleKey.GROW) &&
    org.isActive &&
    org.publicCoursesEnabled &&
    org.enabledModules.includes(ModuleKey.GROW)
  );
}

/** Anyone with the link may preview the course (and, from phase 2, join it). */
export function publicVisible(
  course: Pick<Course, "public" | "status" | "restricted">,
  org: OrgSwitches,
  settings: InstanceSwitches,
): boolean {
  return (
    course.public &&
    course.status === CourseStatus.PUBLISHED &&
    !course.restricted &&
    publicSwitchesOn(org, settings)
  );
}

/** `publicVisible` as a Prisma filter; the instance switches are read beforehand. */
export function publicVisibleWhere(
  settings: InstanceSwitches,
): Prisma.CourseWhereInput {
  if (
    !settings.publicCoursesAllowed ||
    !settings.availableModules.includes(ModuleKey.GROW)
  )
    return { id: { in: [] } };
  return {
    public: true,
    status: CourseStatus.PUBLISHED,
    restricted: false,
    organization: {
      isActive: true,
      publicCoursesEnabled: true,
      enabledModules: { has: ModuleKey.GROW },
    },
  };
}
