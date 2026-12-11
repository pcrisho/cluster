import { PageStatus } from "@prisma/client";
import { resolveCommentsPolicy } from "./page-comments-policy";

const base = {
  instanceAllowed: true,
  orgEnabled: true,
  spaceEnabled: true,
  pageEnabled: true,
  pageStatus: PageStatus.PUBLISHED,
};

describe("resolveCommentsPolicy", () => {
  it("allows commenting when all switches are on and page is PUBLISHED or DRAFT", () => {
    expect(resolveCommentsPolicy(base)).toEqual({
      instanceAllowed: true,
      orgEnabled: true,
      spaceEnabled: true,
      pageEnabled: true,
      featureEnabled: true,
      canComment: true,
      readOnlyReason: null,
    });
    expect(
      resolveCommentsPolicy({ ...base, pageStatus: PageStatus.DRAFT }),
    ).toMatchObject({
      featureEnabled: true,
      canComment: true,
      readOnlyReason: null,
    });
  });

  it("disables the feature completely when instanceAllowed is false", () => {
    expect(
      resolveCommentsPolicy({ ...base, instanceAllowed: false }),
    ).toMatchObject({
      featureEnabled: false,
      canComment: false,
      readOnlyReason: "FEATURE_DISABLED",
    });
  });

  it("disables the feature completely when orgEnabled is false", () => {
    expect(resolveCommentsPolicy({ ...base, orgEnabled: false })).toMatchObject(
      {
        featureEnabled: false,
        canComment: false,
        readOnlyReason: "FEATURE_DISABLED",
      },
    );
  });

  it("prioritizes FEATURE_DISABLED over ARCHIVED, SPACE_DISABLED and PAGE_DISABLED", () => {
    expect(
      resolveCommentsPolicy({
        instanceAllowed: false,
        orgEnabled: false,
        spaceEnabled: false,
        pageEnabled: false,
        pageStatus: PageStatus.ARCHIVED,
      }),
    ).toMatchObject({
      featureEnabled: false,
      canComment: false,
      readOnlyReason: "FEATURE_DISABLED",
    });
  });

  it("freezes comments in read-only mode when page is ARCHIVED", () => {
    expect(
      resolveCommentsPolicy({ ...base, pageStatus: PageStatus.ARCHIVED }),
    ).toMatchObject({
      featureEnabled: true,
      canComment: false,
      readOnlyReason: "PAGE_ARCHIVED",
    });
  });

  it("freezes comments when space comments are disabled (overriding pageEnabled = true)", () => {
    expect(
      resolveCommentsPolicy({ ...base, spaceEnabled: false }),
    ).toMatchObject({
      featureEnabled: true,
      canComment: false,
      readOnlyReason: "SPACE_DISABLED",
    });
  });

  it("freezes comments when page comments are disabled", () => {
    expect(
      resolveCommentsPolicy({ ...base, pageEnabled: false }),
    ).toMatchObject({
      featureEnabled: true,
      canComment: false,
      readOnlyReason: "PAGE_DISABLED",
    });
  });
});
