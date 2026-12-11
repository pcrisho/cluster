import { AccessRole, PageStatus } from "@prisma/client";
import {
  isPageVisible,
  minRole,
  resolvePageRole,
  resolveSpacePageRoles,
  type SpacePageAccessRow,
} from "./page-access";

describe("minRole", () => {
  it("returns null when either side is null", () => {
    expect(minRole(null, AccessRole.EDITOR)).toBeNull();
    expect(minRole(AccessRole.EDITOR, null)).toBeNull();
    expect(minRole(null, null)).toBeNull();
  });

  it("picks the weaker role", () => {
    expect(minRole(AccessRole.EDITOR, AccessRole.VIEWER)).toBe(
      AccessRole.VIEWER,
    );
    expect(minRole(AccessRole.VIEWER, AccessRole.EDITOR)).toBe(
      AccessRole.VIEWER,
    );
    expect(minRole(AccessRole.MANAGER, AccessRole.EDITOR)).toBe(
      AccessRole.EDITOR,
    );
    expect(minRole(AccessRole.EDITOR, AccessRole.EDITOR)).toBe(
      AccessRole.EDITOR,
    );
  });
});

describe("resolvePageRole", () => {
  it("returns null when the user cannot see the space", () => {
    expect(
      resolvePageRole({
        spaceRole: null,
        chain: [{ restricted: true, matchedRoles: [AccessRole.EDITOR] }],
      }),
    ).toBeNull();
  });

  it("always grants MANAGER to space MANAGER (and org ADMIN) regardless of restrictions", () => {
    expect(
      resolvePageRole({
        spaceRole: AccessRole.MANAGER,
        chain: [
          { restricted: true, matchedRoles: [] },
          { restricted: true, matchedRoles: [AccessRole.VIEWER] },
        ],
      }),
    ).toBe(AccessRole.MANAGER);
  });

  it("inherits the space role when no node in the chain is restricted", () => {
    expect(
      resolvePageRole({
        spaceRole: AccessRole.EDITOR,
        chain: [
          { restricted: false, matchedRoles: [] },
          { restricted: false, matchedRoles: [] },
        ],
      }),
    ).toBe(AccessRole.EDITOR);
  });

  it("never elevates a space VIEWER to EDITOR on a restricted page (strict narrowing D2-A1)", () => {
    expect(
      resolvePageRole({
        spaceRole: AccessRole.VIEWER,
        chain: [{ restricted: true, matchedRoles: [AccessRole.EDITOR] }],
      }),
    ).toBe(AccessRole.VIEWER);
  });

  it("narrows a space EDITOR to VIEWER or null on a restricted page", () => {
    expect(
      resolvePageRole({
        spaceRole: AccessRole.EDITOR,
        chain: [{ restricted: true, matchedRoles: [AccessRole.VIEWER] }],
      }),
    ).toBe(AccessRole.VIEWER);

    expect(
      resolvePageRole({
        spaceRole: AccessRole.EDITOR,
        chain: [{ restricted: true, matchedRoles: [] }],
      }),
    ).toBeNull();
  });

  it("takes the strongest matching principal on a single restricted node", () => {
    expect(
      resolvePageRole({
        spaceRole: AccessRole.EDITOR,
        chain: [
          {
            restricted: true,
            matchedRoles: [AccessRole.VIEWER, AccessRole.EDITOR],
          },
        ],
      }),
    ).toBe(AccessRole.EDITOR);
  });

  it("intersects across nested restricted ancestors so descendants never widen access", () => {
    // Ancestor blocks user -> child listing user still results in null
    expect(
      resolvePageRole({
        spaceRole: AccessRole.EDITOR,
        chain: [
          { restricted: true, matchedRoles: [] },
          { restricted: true, matchedRoles: [AccessRole.EDITOR] },
        ],
      }),
    ).toBeNull();

    // Ancestor gives VIEWER, child gives EDITOR -> stays VIEWER
    expect(
      resolvePageRole({
        spaceRole: AccessRole.EDITOR,
        chain: [
          { restricted: true, matchedRoles: [AccessRole.VIEWER] },
          { restricted: true, matchedRoles: [AccessRole.EDITOR] },
        ],
      }),
    ).toBe(AccessRole.VIEWER);

    // Ancestor gives EDITOR, child gives VIEWER -> narrows to VIEWER
    expect(
      resolvePageRole({
        spaceRole: AccessRole.EDITOR,
        chain: [
          { restricted: true, matchedRoles: [AccessRole.EDITOR] },
          { restricted: true, matchedRoles: [AccessRole.VIEWER] },
        ],
      }),
    ).toBe(AccessRole.VIEWER);
  });
});

describe("isPageVisible", () => {
  it("hides drafts and archived pages from VIEWER and null", () => {
    expect(isPageVisible(null, PageStatus.PUBLISHED)).toBe(false);
    expect(isPageVisible(AccessRole.VIEWER, PageStatus.PUBLISHED)).toBe(true);
    expect(isPageVisible(AccessRole.VIEWER, PageStatus.DRAFT)).toBe(false);
    expect(isPageVisible(AccessRole.VIEWER, PageStatus.ARCHIVED)).toBe(false);
    expect(isPageVisible(AccessRole.EDITOR, PageStatus.DRAFT)).toBe(true);
    expect(isPageVisible(AccessRole.EDITOR, PageStatus.ARCHIVED)).toBe(true);
  });
});

describe("resolveSpacePageRoles", () => {
  const tree: SpacePageAccessRow[] = [
    {
      id: "root",
      parentId: null,
      restricted: false,
      status: PageStatus.PUBLISHED,
      title: "Root",
    },
    {
      id: "sec",
      parentId: "root",
      restricted: true,
      status: PageStatus.PUBLISHED,
      title: "Secret",
    },
    {
      id: "child-pub",
      parentId: "sec",
      restricted: false,
      status: PageStatus.PUBLISHED,
      title: "Child Pub",
    },
    {
      id: "child-draft",
      parentId: "sec",
      restricted: false,
      status: PageStatus.DRAFT,
      title: "Child Draft",
    },
    {
      id: "grand",
      parentId: "child-pub",
      restricted: true,
      status: PageStatus.PUBLISHED,
      title: "Grand",
    },
  ];

  it("propagates restriction and inheritedFrom down the subtree", () => {
    const res = resolveSpacePageRoles({
      spaceRole: AccessRole.EDITOR,
      pages: tree,
      matchedByPageId: new Map([
        ["sec", [AccessRole.VIEWER]],
        ["grand", [AccessRole.EDITOR]],
      ]),
    });

    expect(res.get("root")).toEqual({
      role: AccessRole.EDITOR,
      visible: true,
      restricted: false,
      inheritedRestricted: false,
      inheritedFrom: [],
    });
    expect(res.get("sec")).toEqual({
      role: AccessRole.VIEWER,
      visible: true,
      restricted: true,
      inheritedRestricted: false,
      inheritedFrom: [],
    });
    expect(res.get("child-pub")).toEqual({
      role: AccessRole.VIEWER,
      visible: true,
      restricted: false,
      inheritedRestricted: true,
      inheritedFrom: [{ id: "sec", title: "Secret" }],
    });
    // Space EDITOR downgraded to VIEWER on `sec` cannot see a draft child under `sec`
    expect(res.get("child-draft")).toEqual({
      role: AccessRole.VIEWER,
      visible: false,
      restricted: false,
      inheritedRestricted: true,
      inheritedFrom: [{ id: "sec", title: "Secret" }],
    });
    // Grandchild listing EDITOR still capped at VIEWER inherited from `sec`
    expect(res.get("grand")).toEqual({
      role: AccessRole.VIEWER,
      visible: true,
      restricted: true,
      inheritedRestricted: true,
      inheritedFrom: [{ id: "sec", title: "Secret" }],
    });
  });

  it("hides the entire subtree for an excluded space EDITOR", () => {
    const res = resolveSpacePageRoles({
      spaceRole: AccessRole.EDITOR,
      pages: tree,
      matchedByPageId: new Map([["grand", [AccessRole.EDITOR]]]),
    });

    expect(res.get("root")?.visible).toBe(true);
    expect(res.get("sec")?.role).toBeNull();
    expect(res.get("sec")?.visible).toBe(false);
    expect(res.get("child-pub")?.role).toBeNull();
    expect(res.get("child-pub")?.visible).toBe(false);
    expect(res.get("grand")?.role).toBeNull();
    expect(res.get("grand")?.visible).toBe(false);
  });

  it("keeps MANAGER role and accurate inheritance metadata for space MANAGER / ADMIN", () => {
    const res = resolveSpacePageRoles({
      spaceRole: AccessRole.MANAGER,
      pages: tree,
      matchedByPageId: new Map(),
    });

    expect(res.get("child-draft")).toEqual({
      role: AccessRole.MANAGER,
      visible: true,
      restricted: false,
      inheritedRestricted: true,
      inheritedFrom: [{ id: "sec", title: "Secret" }],
    });
    expect(res.get("grand")?.inheritedFrom).toEqual([
      { id: "sec", title: "Secret" },
    ]);
  });

  it("guards against corrupt cycles in parentId without infinite recursion", () => {
    const cyclic: SpacePageAccessRow[] = [
      {
        id: "a",
        parentId: "b",
        restricted: true,
        status: PageStatus.PUBLISHED,
        title: "A",
      },
      {
        id: "b",
        parentId: "a",
        restricted: false,
        status: PageStatus.PUBLISHED,
        title: "B",
      },
    ];
    const res = resolveSpacePageRoles({
      spaceRole: AccessRole.EDITOR,
      pages: cyclic,
      matchedByPageId: new Map(),
    });
    expect(res.get("a")?.role).toBeNull();
    expect(res.get("b")?.role).toBeNull();
  });
});
