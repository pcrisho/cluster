import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { createActor, createTestApp, TestActor } from "../../test-helpers";
import { isolatedOrg, type IsolatedOrg } from "../org/node-partitions.helpers";
import { PrincipalType } from "../org/principal";

describe("KNOW page sharing e2e", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let http: ReturnType<typeof request>;

  let admin: TestActor;
  let manager: TestActor;
  let editor: TestActor;
  let viewer: TestActor;
  let outsider: TestActor;
  let otherOrgAdmin: TestActor;

  let spaceId: string;
  let parentPage: string;
  let childPage: string;
  let areaId: string;
  let positionId: string;

  const api = (p: string) => `/api/v1/know${p}`;
  const send = (
    method: "get" | "post" | "patch" | "delete",
    who: TestActor,
    path: string,
    body?: object,
  ) => {
    const r = http[method](api(path)).set(who.auth);
    return body ? r.send(body) : r;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(SystemPrismaService);
    http = request(app.getHttpServer());

    admin = await createActor(app, "psh-admin", "ADMIN");
    const org = admin.orgId;
    manager = await createActor(app, "psh-manager", "COLLABORATOR", org);
    editor = await createActor(app, "psh-editor", "COLLABORATOR", org);
    viewer = await createActor(app, "psh-viewer", "COLLABORATOR", org);
    outsider = await createActor(app, "psh-out", "COLLABORATOR", org);
    otherOrgAdmin = await createActor(app, "psh-other", "ADMIN");

    spaceId = (
      await prisma.space.create({
        data: {
          name: "PageSharingSpace",
          restricted: true,
          organizationId: org,
          createdBy: admin.id,
        },
      })
    ).id;

    for (const [who, role] of [
      [manager, "MANAGER"],
      [editor, "EDITOR"],
      [viewer, "VIEWER"],
    ] as const) {
      await prisma.spaceAccess.create({
        data: { spaceId, userId: who.id, role, createdById: admin.id },
      });
    }

    parentPage = (
      await prisma.page.create({
        data: {
          spaceId,
          title: "Parent Vault",
          status: "PUBLISHED",
          authorId: admin.id,
          publishedAt: new Date(),
        },
      })
    ).id;
    childPage = (
      await prisma.page.create({
        data: {
          spaceId,
          parentId: parentPage,
          title: "Child Vault",
          status: "PUBLISHED",
          authorId: admin.id,
          publishedAt: new Date(),
        },
      })
    ).id;

    areaId = (
      await prisma.orgNode.create({
        data: { name: "Finance", organizationId: org },
      })
    ).id;
    positionId = (
      await prisma.position.create({
        data: {
          name: "Controller",
          organizationId: org,
          createdById: admin.id,
        },
      })
    ).id;
  });

  afterAll(async () => app?.close());

  describe("authorization", () => {
    it("allows ADMIN and space MANAGER; rejects EDITOR/VIEWER with 403 and outsiders/other org with 404", async () => {
      await send("get", admin, `/pages/${parentPage}/access`).expect(200);
      await send("get", manager, `/pages/${parentPage}/access`).expect(200);

      for (const who of [editor, viewer]) {
        await send("get", who, `/pages/${parentPage}/access`).expect(403);
        await send("patch", who, `/pages/${parentPage}/access`, {
          restricted: true,
        }).expect(403);
        await send("post", who, `/pages/${parentPage}/access`, {
          principalType: PrincipalType.USER,
          principalId: editor.id,
          role: "VIEWER",
        }).expect(403);
      }

      for (const who of [outsider, otherOrgAdmin]) {
        await send("get", who, `/pages/${parentPage}/access`).expect(404);
        await send("patch", who, `/pages/${parentPage}/access`, {
          restricted: true,
        }).expect(404);
        await send("post", who, `/pages/${parentPage}/access`, {
          principalType: PrincipalType.USER,
          principalId: editor.id,
          role: "VIEWER",
        }).expect(404);
      }
    });
  });

  describe("toggle restricted, CRUD entries, inheritedFrom and audit", () => {
    it("toggles restricted, reports inheritedFrom on child, supports user/area/position CRUD, and audits", async () => {
      // Initially unrestricted
      const initial = (
        await send("get", manager, `/pages/${parentPage}/access`).expect(200)
      ).body;
      expect(initial).toEqual({
        restricted: false,
        inheritedFrom: [],
        spaceRestricted: true,
        entries: [],
        hiddenCount: 0,
      });

      // Restrict parent -> editor immediately loses access (404), child reports inheritedFrom
      const toggled = (
        await send("patch", manager, `/pages/${parentPage}/access`, {
          restricted: true,
        }).expect(200)
      ).body;
      expect(toggled.restricted).toBe(true);
      await send("get", editor, `/pages/${parentPage}`).expect(404);
      await send("get", editor, `/pages/${childPage}`).expect(404);

      const childAccess = (
        await send("get", manager, `/pages/${childPage}/access`).expect(200)
      ).body;
      expect(childAccess.restricted).toBe(false);
      expect(childAccess.inheritedFrom).toEqual([
        { id: parentPage, title: "Parent Vault" },
      ]);

      // Rejects MANAGER role on page access
      await send("post", manager, `/pages/${parentPage}/access`, {
        principalType: PrincipalType.USER,
        principalId: editor.id,
        role: "MANAGER",
      }).expect(400);

      // Add user, area, position; upsert updates existing principal
      const added = (
        await send("post", manager, `/pages/${parentPage}/access`, {
          principalType: PrincipalType.USER,
          principalId: editor.id,
          role: "VIEWER",
        }).expect(201)
      ).body;
      expect(added.role).toBe("VIEWER");
      expect(added.principal.id).toBe(editor.id);

      // Editor can now read parent and child as VIEWER, not edit
      expect(
        (await send("get", editor, `/pages/${childPage}`).expect(200)).body.data
          .myRole,
      ).toBe("VIEWER");

      // Upsert same user to EDITOR
      const upserted = (
        await send("post", manager, `/pages/${parentPage}/access`, {
          principalType: PrincipalType.USER,
          principalId: editor.id,
          role: "EDITOR",
        }).expect(201)
      ).body;
      expect(upserted.id).toBe(added.id);
      expect(upserted.role).toBe("EDITOR");
      expect(
        (await send("get", editor, `/pages/${childPage}`).expect(200)).body.data
          .myRole,
      ).toBe("EDITOR");

      // Update role via PATCH /:entryId (also rejects MANAGER)
      await send("patch", manager, `/pages/${parentPage}/access/${added.id}`, {
        role: "MANAGER",
      }).expect(400);
      const patched = (
        await send(
          "patch",
          manager,
          `/pages/${parentPage}/access/${added.id}`,
          { role: "VIEWER" },
        ).expect(200)
      ).body;
      expect(patched.role).toBe("VIEWER");

      // Add area and position
      const areaEntry = (
        await send("post", manager, `/pages/${parentPage}/access`, {
          principalType: PrincipalType.ORG_NODE,
          principalId: areaId,
          role: "VIEWER",
        }).expect(201)
      ).body;
      const posEntry = (
        await send("post", manager, `/pages/${parentPage}/access`, {
          principalType: PrincipalType.POSITION,
          principalId: positionId,
          role: "EDITOR",
        }).expect(201)
      ).body;
      expect(areaEntry.principal.type).toBe("ORG_NODE");
      expect(posEntry.principal.type).toBe("POSITION");

      // Remove user entry -> editor loses access again
      await send(
        "delete",
        manager,
        `/pages/${parentPage}/access/${added.id}`,
      ).expect(204);
      await send("get", editor, `/pages/${parentPage}`).expect(404);

      // Rejects foreign org principal
      await send("post", manager, `/pages/${parentPage}/access`, {
        principalType: PrincipalType.USER,
        principalId: otherOrgAdmin.id,
        role: "VIEWER",
      }).expect(404);

      // Verify audit log
      const audits = await prisma.auditLog.findMany({
        where: { organizationId: admin.orgId, entityType: "PageAccess" },
      });
      const actions = new Set(audits.map((a) => a.action));
      expect(actions).toEqual(new Set(["PageAccess.SET", "PageAccess.REMOVE"]));

      // Unrestrict parent -> editor regains full space EDITOR role
      await send("patch", manager, `/pages/${parentPage}/access`, {
        restricted: false,
      }).expect(200);
      expect(
        (await send("get", editor, `/pages/${parentPage}`).expect(200)).body
          .data.myRole,
      ).toBe("EDITOR");
    });
  });

  describe("node-partitions scope isolation", () => {
    let iso: IsolatedOrg;
    let isoSpace: string;
    let isoPage: string;
    let entryOfB: string;

    beforeAll(async () => {
      iso = await isolatedOrg(app);
      isoSpace = (
        await prisma.space.create({
          data: {
            name: "IsoPageSpace",
            restricted: true,
            organizationId: iso.orgId,
            createdBy: iso.admin.id,
          },
        })
      ).id;
      await prisma.spaceAccess.create({
        data: {
          spaceId: isoSpace,
          userId: iso.a.id,
          role: "MANAGER",
          createdById: iso.admin.id,
        },
      });
      isoPage = (
        await prisma.page.create({
          data: {
            spaceId: isoSpace,
            title: "Iso Page",
            restricted: true,
            status: "PUBLISHED",
            authorId: iso.admin.id,
            publishedAt: new Date(),
          },
        })
      ).id;
      // Admin grants entries in node A and node B
      await send("post", iso.admin, `/pages/${isoPage}/access`, {
        principalType: PrincipalType.ORG_NODE,
        principalId: iso.nodes.areaA,
        role: "VIEWER",
      }).expect(201);
      entryOfB = (
        await send("post", iso.admin, `/pages/${isoPage}/access`, {
          principalType: PrincipalType.USER,
          principalId: iso.b.id,
          role: "VIEWER",
        }).expect(201)
      ).body.id;
    });

    afterAll(async () => {
      await prisma.organization.update({
        where: { id: iso.orgId },
        data: { isolateRootNodes: false },
      });
      await prisma.instanceSettings.update({
        where: { id: 1 },
        data: { nodeIsolationAllowed: false },
      });
    });

    it("hides entries outside caller partition in hiddenCount and blocks reading/modifying them", async () => {
      const list = (
        await send("get", iso.a, `/pages/${isoPage}/access`).expect(200)
      ).body;
      expect(list.entries.map((e: { id: string }) => e.id)).not.toContain(
        entryOfB,
      );
      expect(list.hiddenCount).toBe(1);

      // Cannot update, remove or add principals from node B
      await send("patch", iso.a, `/pages/${isoPage}/access/${entryOfB}`, {
        role: "EDITOR",
      }).expect(404);
      await send(
        "delete",
        iso.a,
        `/pages/${isoPage}/access/${entryOfB}`,
      ).expect(404);
      await send("post", iso.a, `/pages/${isoPage}/access`, {
        principalType: PrincipalType.USER,
        principalId: iso.b.id,
        role: "EDITOR",
      }).expect(404);
    });
  });
});
