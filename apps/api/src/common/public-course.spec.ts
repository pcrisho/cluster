import { CourseStatus, ModuleKey } from "@prisma/client";
import {
  publicSwitchesOn,
  publicVisible,
  publicVisibleWhere,
} from "./public-course";

const course = {
  public: true,
  status: CourseStatus.PUBLISHED,
  restricted: false,
};
const org = {
  isActive: true,
  publicCoursesEnabled: true,
  enabledModules: [ModuleKey.GROW],
};
const settings = {
  publicCoursesAllowed: true,
  availableModules: [ModuleKey.GROW],
};

describe("publicVisible", () => {
  it("holds when every switch is on", () => {
    expect(publicVisible(course, org, settings)).toBe(true);
  });

  it.each([
    ["course not public", { ...course, public: false }, org, settings],
    ["draft", { ...course, status: CourseStatus.DRAFT }, org, settings],
    ["archived", { ...course, status: CourseStatus.ARCHIVED }, org, settings],
    ["restricted", { ...course, restricted: true }, org, settings],
    [
      "organization switch off",
      course,
      { ...org, publicCoursesEnabled: false },
      settings,
    ],
    ["organization suspended", course, { ...org, isActive: false }, settings],
    [
      "GROW off in the organization",
      course,
      { ...org, enabledModules: [] },
      settings,
    ],
    [
      "instance switch off",
      course,
      org,
      { ...settings, publicCoursesAllowed: false },
    ],
    [
      "GROW off in the instance",
      course,
      org,
      { ...settings, availableModules: [] },
    ],
  ])("fails when %s", (_, c, o, s) => {
    expect(publicVisible(c, o, s)).toBe(false);
  });

  it("gates the logo on the switches only", () => {
    expect(publicSwitchesOn(org, settings)).toBe(true);
    expect(
      publicSwitchesOn({ ...org, publicCoursesEnabled: false }, settings),
    ).toBe(false);
  });

  it("filters nothing in when the instance switches are off", () => {
    expect(
      publicVisibleWhere({ ...settings, publicCoursesAllowed: false }),
    ).toEqual({
      id: { in: [] },
    });
    expect(publicVisibleWhere(settings)).toMatchObject({
      public: true,
      status: CourseStatus.PUBLISHED,
      restricted: false,
    });
  });
});
