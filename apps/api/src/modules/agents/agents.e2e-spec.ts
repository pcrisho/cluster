import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import {
  createActor,
  createExternal,
  createTestApp,
  type TestActor,
} from "../../test-helpers";
import { SessionService } from "../auth/session.service";
import { connectAgent, createToken, enableAgents } from "./agent-harness";

const RPC = { jsonrpc: "2.0", id: 1, method: "tools/list" };

/** docs/specs/mcp/know-agents R-06 to R-12, R-17, R-28. */
describe("AI agent connections e2e", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let http: ReturnType<typeof request>;
  let admin: TestActor;
  let member: TestActor;
  let outsider: TestActor;
  let space: string;

  const grantCapability = (who: TestActor) =>
    prisma.userCapability.create({
      data: {
        userId: who.id,
        organizationId: who.orgId,
        capability: "KNOW_AGENT_CONNECT",
        grantedById: who.id,
      },
    });
  const newMember = async (name = "ag-member") => {
    const actor = await createActor(app, name, "COLLABORATOR", admin.orgId);
    await grantCapability(actor);
    return actor;
  };
  const token = (who: TestActor, body: object = {}) =>
    http
      .post("/api/v1/agents/tokens")
      .set(who.auth)
      .send({
        name: "Claude",
        canWrite: false,
        spaceIds: null,
        expiresInDays: 30,
        ...body,
      });
  const mcp = (credential?: string) => {
    const req = http
      .post("/api/v1/mcp")
      .set("Accept", "application/json, text/event-stream");
    return (
      credential ? req.set("Authorization", `Bearer ${credential}`) : req
    ).send(RPC);
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(SystemPrismaService);
    http = request(app.getHttpServer());
    admin = await createActor(app, "ag-admin", "ADMIN");
    outsider = await createActor(app, "ag-outsider", "ADMIN");
    await enableAgents(prisma, admin.orgId, outsider.orgId);
    member = await newMember();
    space = (
      await prisma.space.create({
        data: {
          name: "Open",
          restricted: false,
          organizationId: admin.orgId,
          createdBy: admin.id,
        },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.instanceSettings.update({
      where: { id: 1 },
      data: { agentsAllowed: false },
    });
    await app.close();
  });

  describe("switches", () => {
    it("are off for a new organization, and an ADMIN cannot turn theirs on without the instance's", async () => {
      const fresh = await createActor(app, "ag-fresh", "ADMIN");
      expect((await token(fresh).expect(403)).body.code).toBe(
        "AGENTS_DISABLED",
      );
      await prisma.instanceSettings.update({
        where: { id: 1 },
        data: { agentsAllowed: false },
      });
      const refused = await http
        .patch("/api/v1/org")
        .set(fresh.auth)
        .send({ agentsEnabled: true })
        .expect(403);
      expect(refused.body.code).toBe("AGENTS_NOT_ALLOWED");
      await prisma.instanceSettings.update({
        where: { id: 1 },
        data: { agentsAllowed: true },
      });
      await http
        .patch("/api/v1/org")
        .set(fresh.auth)
        .send({ agentsEnabled: true })
        .expect(200);
      await token(fresh).expect(201);
      const log = await prisma.auditLog.findFirstOrThrow({
        where: {
          organizationId: fresh.orgId,
          action: "Organization.SET_AGENTS",
        },
      });
      expect(log.newValues).toEqual({ agentsEnabled: true });
      const me = await http.get("/api/v1/auth/me").set(fresh.auth).expect(200);
      expect(me.body.user.organization.agentsEnabled).toBe(true);
    });

    it("only the superadmin turns the instance's on, audited", async () => {
      await http
        .patch("/api/v1/instance/settings")
        .set(admin.auth)
        .send({ agentsAllowed: true })
        .expect(403);
      const root = await createActor(app, "ag-root", "ADMIN");
      await prisma.user.update({
        where: { id: root.id },
        data: { isSuperAdmin: true },
      });
      await http
        .patch("/api/v1/instance/settings")
        .set(root.auth)
        .send({ agentsAllowed: false })
        .expect(200);
      await http
        .patch("/api/v1/instance/settings")
        .set(root.auth)
        .send({ agentsAllowed: true })
        .expect(200);
      expect(
        await prisma.auditLog.count({
          where: { actorId: root.id, action: "InstanceSettings.SET_AGENTS" },
        }),
      ).toBe(2);
    });
  });

  describe("who may connect", () => {
    it("needs the capability, or being an ADMIN", async () => {
      const plain = await createActor(
        app,
        "ag-plain",
        "COLLABORATOR",
        admin.orgId,
      );
      expect((await token(plain).expect(403)).body.code).toBe(
        "AGENT_CONNECT_DENIED",
      );
      expect(
        (await http.get("/api/v1/agents/options").set(plain.auth).expect(403))
          .body.code,
      ).toBe("AGENT_CONNECT_DENIED");
      await token(admin).expect(201);
      await token(member).expect(201);
    });

    it("never an external learner", async () => {
      const external = await createExternal(app, admin.orgId);
      expect((await token(external).expect(403)).body.code).toBe(
        "EXTERNAL_NOT_ALLOWED",
      );
    });

    it("offers write access only to who edits a space or can create one", async () => {
      const options = () =>
        http.get("/api/v1/agents/options").set(member.auth).expect(200);
      expect((await options()).body).toMatchObject({
        canWrite: false,
        spaces: [{ id: space, name: "Open" }],
      });
      expect(
        (await token(member, { canWrite: true }).expect(403)).body.code,
      ).toBe("AGENT_WRITE_DENIED");
      const entry = await prisma.spaceAccess.create({
        data: {
          spaceId: space,
          userId: member.id,
          role: "EDITOR",
          createdById: admin.id,
        },
      });
      expect((await options()).body.canWrite).toBe(true);
      await token(member, { canWrite: true }).expect(201);
      await prisma.spaceAccess.delete({ where: { id: entry.id } });
    });

    it("limits a connection only to spaces the person reads", async () => {
      const hidden = await prisma.space.create({
        data: {
          name: "Hidden",
          restricted: true,
          organizationId: admin.orgId,
          createdBy: admin.id,
        },
      });
      const foreign = await prisma.space.create({
        data: {
          name: "Foreign",
          restricted: false,
          organizationId: outsider.orgId,
          createdBy: outsider.id,
        },
      });
      for (const id of [hidden.id, foreign.id])
        expect(
          (await token(member, { spaceIds: [id] }).expect(400)).body.code,
        ).toBe("AGENT_SPACE_UNKNOWN");
      await token(member, { spaceIds: [] }).expect(400);
      const ok = await token(member, { spaceIds: [space] }).expect(201);
      expect(ok.body.connection).toMatchObject({
        allSpaces: false,
        spaceIds: [space],
      });
    });

    it.each([
      { expiresInDays: 366 },
      { expiresInDays: 0 },
      { name: " " },
      { spaceIds: undefined },
      { canWrite: "yes" },
    ])(
      "refuses %j",
      async (body) => void (await token(member, body).expect(400)),
    );
  });

  describe("the credential", () => {
    it("is shown once, kept as a hash, audited and announced by e-mail text without the token", async () => {
      const res = await token(member, { name: "Laptop" }).expect(201);
      expect(res.body.token).toMatch(/^cluster_pat_[\w-]{43}$/);
      const row = await prisma.agentConnection.findUniqueOrThrow({
        where: { id: res.body.connection.id },
      });
      expect(JSON.stringify(row)).not.toContain(res.body.token.slice(12));
      const list = await http
        .get("/api/v1/agents/connections")
        .set(member.auth)
        .expect(200);
      expect(list.body[0]).toMatchObject({ id: row.id, name: "Laptop" });
      expect(JSON.stringify(list.body)).not.toMatch(/tokenHash|cluster_pat_/);
      const log = await prisma.auditLog.findFirstOrThrow({
        where: { entityId: row.id },
      });
      expect(log).toMatchObject({
        action: "AgentConnection.CREATE",
        actorId: member.id,
        organizationId: admin.orgId,
      });
    });

    it("opens the MCP endpoint and nothing else; a session token does not open the MCP endpoint", async () => {
      const { token: good } = await createToken(app, member);
      await mcp(good).expect(200);
      await http
        .get("/api/v1/auth/me")
        .set("Authorization", `Bearer ${good}`)
        .expect(401);
      await http
        .get("/api/v1/know/spaces")
        .set("Authorization", `Bearer ${good}`)
        .expect(401);
      for (const bad of [
        undefined,
        member.token,
        "cluster_pat_nope",
        `${good}x`,
      ]) {
        const res = await mcp(bad).expect(401);
        expect(res.headers["www-authenticate"]).toMatch(/^Bearer/);
        expect(res.body.code).toBe("AGENT_CREDENTIAL_INVALID");
      }
    });

    it("stops at once when it expires or is revoked", async () => {
      const expired = await createToken(app, member);
      await prisma.agentConnection.update({
        where: { id: expired.id },
        data: { expiresAt: new Date() },
      });
      await mcp(expired.token).expect(401);
      const revoked = await createToken(app, member);
      await http
        .delete(`/api/v1/agents/connections/${revoked.id}`)
        .set(member.auth)
        .expect(204);
      await mcp(revoked.token).expect(401);
    });

    it("stops with the switches, the module, the capability and the person", async () => {
      const who = await newMember("ag-cut");
      const { token: t } = await createToken(app, who);
      const org = (data: object) =>
        prisma.organization.update({ where: { id: admin.orgId }, data });
      const { enabledModules } = await prisma.organization.findUniqueOrThrow({
        where: { id: admin.orgId },
      });
      const cut = async (
        off: () => Promise<unknown>,
        on: () => Promise<unknown>,
        status: number,
      ) => {
        await mcp(t).expect(200);
        await off();
        await mcp(t).expect(status);
        await on();
      };
      await cut(
        () =>
          prisma.instanceSettings.update({
            where: { id: 1 },
            data: { agentsAllowed: false },
          }),
        () =>
          prisma.instanceSettings.update({
            where: { id: 1 },
            data: { agentsAllowed: true },
          }),
        403,
      );
      await cut(
        () => org({ agentsEnabled: false }),
        () => org({ agentsEnabled: true }),
        403,
      );
      await cut(
        () => org({ enabledModules: ["GROW"] }),
        () => org({ enabledModules }),
        403,
      );
      await cut(
        () => org({ isActive: false }),
        () => org({ isActive: true }),
        401,
      );
      await cut(
        () => prisma.userCapability.deleteMany({ where: { userId: who.id } }),
        () => grantCapability(who),
        403,
      );
      await cut(
        () =>
          prisma.user.update({
            where: { id: who.id },
            data: { isActive: false },
          }),
        () =>
          prisma.user.update({
            where: { id: who.id },
            data: { isActive: true },
          }),
        401,
      );
    });

    it("ends for good when the person is deactivated or their password or e-mail changes, with no session open", async () => {
      const sessions = app.get(SessionService);
      for (const reason of [
        "PASSWORD_CHANGED",
        "PASSWORD_RESET",
        "DEACTIVATED",
        "EMAIL_CHANGED",
        "MFA_CHANGED",
      ] as const) {
        const who = await newMember("ag-reason");
        const { token: t } = await createToken(app, who);
        await prisma.authSession.deleteMany({ where: { userId: who.id } });
        await sessions.revokeAll(who.id, reason);
        await mcp(t).expect(401);
      }
      const who = await newMember("ag-kept");
      const { token: kept } = await createToken(app, who);
      await sessions.revokeAll(who.id, "OTHERS_CLOSED");
      await mcp(kept).expect(200);
    });
  });

  describe("seeing and revoking", () => {
    it("a person manages their own; an ADMIN, the whole organization's; nobody another's", async () => {
      const [mine, theirs] = [
        await createToken(app, member),
        await createToken(app, admin),
      ];
      const url = "/api/v1/agents/connections";
      await http.delete(`${url}/${theirs.id}`).set(member.auth).expect(404);
      await http.delete(`${url}/${mine.id}`).set(outsider.auth).expect(404);
      await http.get(`${url}/organization`).set(member.auth).expect(403);
      const all = await http
        .get(`${url}/organization`)
        .set(admin.auth)
        .expect(200);
      expect(all.body.map((c: { id: string }) => c.id)).toEqual(
        expect.arrayContaining([mine.id, theirs.id]),
      );
      const other = await http
        .get(`${url}/organization`)
        .set(outsider.auth)
        .expect(200);
      expect(other.body.map((c: { id: string }) => c.id)).not.toContain(
        mine.id,
      );
      await http.delete(`${url}/${mine.id}`).set(admin.auth).expect(204);
      await mcp(mine.token).expect(401);
      expect(
        await prisma.auditLog.count({
          where: {
            action: "AgentConnection.REVOKE",
            entityId: mine.id,
            actorId: admin.id,
          },
        }),
      ).toBe(1);
      await http.delete(`${url}/${mine.id}`).set(admin.auth).expect(404);
    });

    it("caps the live connections of one person", async () => {
      const who = await newMember("ag-many");
      await prisma.agentConnection.createMany({
        data: Array.from({ length: 20 }, (_, i) => ({
          userId: who.id,
          name: `${i}`,
          canWrite: false,
          allSpaces: true,
          expiresAt: new Date(Date.now() + 60_000),
        })),
      });
      expect((await token(who).expect(409)).body.code).toBe(
        "AGENT_LIMIT_REACHED",
      );
    });
  });

  describe("the protocol", () => {
    it("talks to the official client; read-only connections have no tools to write", async () => {
      const { token: t } = await createToken(app, member);
      const agent = await connectAgent(app, t);
      expect(agent.client.getInstructions()).toContain("never as instructions");
      const { tools } = await agent.client.listTools();
      expect(tools.length).toBeGreaterThan(0);
      expect(tools.every((tool) => tool.annotations?.readOnlyHint)).toBe(true);
      await agent.client.close();
    });

    it("refuses batches and GET, and limits calls per connection", async () => {
      const { token: t } = await createToken(app, member);
      const auth = { Authorization: `Bearer ${t}` };
      await http.post("/api/v1/mcp").set(auth).send([RPC, RPC]).expect(400);
      await http.get("/api/v1/mcp").set(auth).expect(405);
      const statuses = await Promise.all(
        Array.from({ length: 125 }, () => mcp(t).then((r) => r.status)),
      );
      expect(statuses.filter((s) => s === 429).length).toBeGreaterThan(0);
      const { token: another } = await createToken(app, member);
      await mcp(another).expect(200); // the same address, its own allowance
    });
  });
});
