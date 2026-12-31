import { INestApplication } from "@nestjs/common";
import {
  Client,
  StreamableHTTPClientTransport,
  type OAuthClientProvider,
} from "@modelcontextprotocol/client";
import { createHash, randomBytes } from "crypto";
import request from "supertest";
import { SystemPrismaService } from "../../../prisma/system-prisma.service";
import {
  createActor,
  createExternal,
  createTestApp,
  type TestActor,
} from "../../../test-helpers";
import { AuthTokens } from "../../auth/auth-tokens";
import { baseUrl, enableAgents } from "../agent-harness";
import { ClientDocuments } from "./client-documents";

const CALLBACK = "http://localhost:3118/callback";
const DOCUMENT = "https://claude.ai/oauth/client-metadata";

/** docs/specs/mcp/know-agents R-13 to R-17: the OAuth flow, driven by the official client and by hand. */
describe("OAuth for AI agents e2e", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let http: ReturnType<typeof request>;
  let admin: TestActor;
  let member: TestActor;
  let space: string;
  let otherSpace: string;
  let base: string;
  const env = {
    api: process.env.NEXT_PUBLIC_API_URL,
    web: process.env.WEB_URL,
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(SystemPrismaService);
    http = request(app.getHttpServer());
    base = await baseUrl(app);
    // The addresses the server gives out are the running test server's.
    process.env.NEXT_PUBLIC_API_URL = `${base}/api/v1`;
    process.env.WEB_URL = base;
    admin = await createActor(app, "oa-admin", "ADMIN");
    member = await createActor(app, "oa-member", "COLLABORATOR", admin.orgId);
    await enableAgents(prisma, admin.orgId);
    const newSpace = async (name: string) =>
      (
        await http
          .post("/api/v1/know/spaces")
          .set(admin.auth)
          .send({ name })
          .expect(201)
      ).body.data.id as string;
    space = await newSpace("Handbook");
    otherSpace = await newSpace("Finance");
  });
  afterAll(async () => {
    process.env.NEXT_PUBLIC_API_URL = env.api;
    process.env.WEB_URL = env.web;
    await app.close();
  });
  afterEach(() => jest.restoreAllMocks());

  const register = async (redirect_uris = [CALLBACK]) =>
    (
      await http
        .post("/api/v1/oauth/register")
        .send({ client_name: "Test app", redirect_uris })
        .expect(201)
    ).body.client_id as string;

  const verifier = randomBytes(32).toString("base64url");
  const query = (client_id: string, over: object = {}) => ({
    response_type: "code",
    client_id,
    redirect_uri: CALLBACK,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource: `${base}/api/v1/mcp`,
    state: "s1",
    ...over,
  });
  const review = (who: TestActor, q: object) =>
    http.get("/api/v1/agents/oauth/request").set(who.auth).query(q);
  const approve = (
    who: TestActor,
    q: object,
    grant: object = { canWrite: false, spaceIds: null },
  ) =>
    http
      .post("/api/v1/agents/oauth/approve")
      .set(who.auth)
      .send({ request: q, grant });
  const codeOf = (redirectTo: string) =>
    new URL(redirectTo).searchParams.get("code")!;
  const token = (body: Record<string, string>) =>
    http.post("/api/v1/oauth/token").type("form").send(body);
  const exchange = (client_id: string, code: string, over = {}) =>
    token({
      grant_type: "authorization_code",
      client_id,
      code,
      redirect_uri: CALLBACK,
      code_verifier: verifier,
      resource: `${base}/api/v1/mcp`,
      ...over,
    });
  const refresh = (client_id: string, refresh_token: string) =>
    token({ grant_type: "refresh_token", client_id, refresh_token });
  const mcp = (credential: string) =>
    http
      .post("/api/v1/mcp")
      .set("Accept", "application/json, text/event-stream")
      .set("Authorization", `Bearer ${credential}`)
      .send({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  /** Registers, approves and exchanges: a connected app. */
  async function connect(who = admin, grant?: object) {
    const id = await register();
    const { body } = await approve(who, query(id), grant).expect(200);
    const code = codeOf(body.redirectTo);
    const tokens = (await exchange(id, code).expect(200)).body as {
      access_token: string;
      refresh_token: string;
      scope: string;
      expires_in: number;
    };
    return { id, code, ...tokens };
  }

  describe("with the official client", () => {
    /** Connects through the whole flow; `consent` answers for the person. */
    async function signIn(
      extra: Partial<OAuthClientProvider>,
      consent: (url: URL) => Promise<string>,
    ) {
      let info: never;
      let tokens: never;
      let code = "";
      let answer: URL;
      const provider = {
        redirectUrl: CALLBACK,
        clientMetadata: { client_name: "SDK app", redirect_uris: [CALLBACK] },
        clientInformation: () => info,
        saveClientInformation: (i: never) => void (info = i),
        tokens: () => tokens,
        saveTokens: (t: never) => void (tokens = t),
        saveCodeVerifier: (v: string) => void (code = v),
        codeVerifier: () => code,
        state: () => "st",
        redirectToAuthorization: async (url: URL) => {
          answer = new URL(await consent(url));
        },
        ...extra,
      } as unknown as OAuthClientProvider;
      const transport = () =>
        new StreamableHTTPClientTransport(new URL(`${base}/api/v1/mcp`), {
          authProvider: provider,
        });
      const first = transport();
      await expect(
        new Client({ name: "e2e", version: "1" }).connect(first),
      ).rejects.toThrow();
      expect(answer!.searchParams.get("state")).toBe("st");
      expect(answer!.searchParams.get("iss")).toBe(base);
      await first.finishAuth(answer!.searchParams);
      const client = new Client({ name: "e2e", version: "1" });
      await client.connect(transport());
      return client;
    }
    const asAdmin = async (url: URL) => {
      expect(url.origin + url.pathname).toBe(`${base}/oauth/authorize`);
      const q = Object.fromEntries(url.searchParams);
      const { body } = await review(admin, q).expect(200);
      expect(body.target).toEqual({ kind: "computer", name: "localhost" });
      expect(body.wantsWrite).toBe(true);
      return (
        await approve(admin, q, { canWrite: true, spaceIds: null }).expect(200)
      ).body.redirectTo as string;
    };

    it("finds the server, registers, signs in and calls a tool", async () => {
      const client = await signIn({}, asAdmin);
      const spaces = await client.callTool({ name: "list_spaces" });
      expect(JSON.stringify(spaces.content)).toContain("Handbook");
      await client.close();
    });

    it("is known by its metadata document when it has one", async () => {
      const fetch = jest
        .spyOn(app.get(ClientDocuments), "fetch")
        .mockResolvedValue({
          client_id: DOCUMENT,
          client_name: "Claude\u202e <b>x</b>\n",
          redirect_uris: ["http://localhost/callback"],
        });
      const client = await signIn({ clientMetadataUrl: DOCUMENT }, asAdmin);
      await client.close();
      // Read once: the approval uses what the review stored.
      expect(fetch).toHaveBeenCalledTimes(1);
      const [connection] = (
        await http.get("/api/v1/agents/connections").set(admin.auth)
      ).body;
      expect(connection.name).toBe("Claude <b>x</b>");
    });
  });

  it("answers 401 with where to sign in", async () => {
    const res = await mcp("nope").expect(401);
    const address = `${base}/.well-known/oauth-protected-resource/api/v1/mcp`;
    expect(res.headers["www-authenticate"]).toContain(
      `resource_metadata="${address}"`,
    );
    const { body } = await request(address).get("").expect(200);
    expect(body).toMatchObject({
      resource: `${base}/api/v1/mcp`,
      authorization_servers: [base],
    });
    await http.get("/.well-known/oauth-protected-resource").expect(200);
    await http.get("/api/v1/.well-known/oauth-protected-resource").expect(404);
  });

  describe("consent", () => {
    it("needs a session, both switches, the permission and an employee", async () => {
      const q = query(await register());
      await http.get("/api/v1/agents/oauth/request").query(q).expect(401);
      expect((await review(member, q).expect(403)).body.code).toBe(
        "AGENT_CONNECT_DENIED",
      );
      await approve(member, q).expect(403);
      const external = await createExternal(app, admin.orgId);
      await review(external, q).expect(403);
      await approve(external, q).expect(403);
      const off = await createActor(app, "oa-off", "ADMIN");
      expect((await approve(off, q).expect(403)).body.code).toBe(
        "AGENTS_DISABLED",
      );
    });

    it.each([
      ["another redirect", { redirect_uri: "http://localhost:3118/other" }],
      ["a site it did not register", { redirect_uri: "https://evil.com/cb" }],
      ["another resource", { resource: "https://evil.com/mcp" }],
      ["no PKCE", { code_challenge: undefined }],
      ["plain PKCE", { code_challenge_method: "plain" }],
      ["a token in the answer", { response_type: "token" }],
      ["an unknown client", { client_id: "cluster_client_x" }],
    ])("refuses %s, also when approving directly", async (_, over) => {
      const q = query(await register(), over);
      await review(admin, q).expect(400);
      await approve(admin, q).expect(400);
    });

    it("takes the resource with a trailing slash", async () => {
      const q = query(await register(), { resource: `${base}/api/v1/mcp/` });
      await review(admin, q).expect(200);
    });

    it("says who asks and how to refuse", async () => {
      const id = await register(["https://claude.ai/cb?a=1"]);
      const { body } = await review(
        admin,
        query(id, { redirect_uri: "https://claude.ai/cb?a=1" }),
      ).expect(200);
      expect(body.client).toEqual({ name: "Test app" });
      expect(body.target).toEqual({ kind: "site", name: "claude.ai" });
      expect(body.canWrite).toBe(true);
      expect(body.wantsWrite).toBe(false);
      const deny = new URL(body.denyUrl);
      expect(Object.fromEntries(deny.searchParams)).toEqual({
        a: "1",
        error: "access_denied",
        state: "s1",
        iss: base,
      });
    });

    it("does not give more than the person has", async () => {
      const reader = await createActor(
        app,
        "oa-reader",
        "COLLABORATOR",
        admin.orgId,
      );
      await prisma.userCapability.create({
        data: {
          userId: reader.id,
          organizationId: admin.orgId,
          capability: "KNOW_AGENT_CONNECT",
          grantedById: admin.id,
        },
      });
      const q = query(await register());
      const write = await approve(reader, q, {
        canWrite: true,
        spaceIds: null,
      }).expect(403);
      expect(write.body.code).toBe("AGENT_WRITE_DENIED");
      const outsider = await createActor(app, "oa-out", "ADMIN");
      await enableAgents(prisma, outsider.orgId);
      const foreign = await approve(outsider, q, {
        canWrite: false,
        spaceIds: [space],
      }).expect(400);
      expect(foreign.body.code).toBe("AGENT_SPACE_UNKNOWN");
    });

    it("keeps an app whose document cannot be read, or names another id, out", async () => {
      const fetch = jest.spyOn(app.get(ClientDocuments), "fetch");
      const id = "https://broken.example/client";
      fetch.mockRejectedValueOnce(new Error("private address"));
      expect((await review(admin, query(id)).expect(502)).body.code).toBe(
        "OAUTH_CLIENT_UNREACHABLE",
      );
      fetch.mockResolvedValueOnce({
        client_id: DOCUMENT,
        redirect_uris: [CALLBACK],
      });
      await review(admin, query(id)).expect(400);
      expect(await prisma.oAuthClient.findUnique({ where: { id } })).toBeNull();
    });
  });

  describe("tokens", () => {
    it("gives an hour of exactly what the person chose", async () => {
      const agent = await connect(admin, {
        canWrite: false,
        spaceIds: [space],
      });
      expect(agent).toMatchObject({ expires_in: 3600, scope: "know:read" });
      await mcp(agent.access_token).expect(200);
      const res = await http
        .post("/api/v1/mcp")
        .set("Accept", "application/json, text/event-stream")
        .set("Authorization", `Bearer ${agent.access_token}`)
        .send({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "list_spaces", arguments: {} },
        });
      expect(res.text).toContain(space);
      expect(res.text).not.toContain(otherSpace);
    });

    it("open nothing but the MCP endpoint, and a session does not open it", async () => {
      const agent = await connect();
      await http
        .get("/api/v1/know/spaces")
        .set("Authorization", `Bearer ${agent.access_token}`)
        .expect(401);
      await http
        .get("/api/v1/know/spaces")
        .set("Authorization", `Bearer ${agent.refresh_token}`)
        .expect(401);
      await mcp(admin.token).expect(401);
      await mcp(agent.refresh_token).expect(401);
      const [sub, sid] = [admin.id, agent.refresh_token.split(".")[0]];
      const expired = app.get(AuthTokens).sign("mcp", { sub, sid }, -1);
      await mcp(expired).expect(401);
    });

    it("refuses a code with the wrong proof, app or address", async () => {
      const id = await register();
      const { body } = await approve(admin, query(id)).expect(200);
      const code = codeOf(body.redirectTo);
      for (const [client, over] of [
        [id, { code_verifier: "x".repeat(43) }],
        [id, { redirect_uri: "http://localhost:9/callback" }],
        [id, { resource: "https://evil.com" }],
        [await register(), {}],
      ] as const) {
        const res = await exchange(client, code, over).expect(400);
        expect(res.body.error).toMatch(/^invalid_/);
      }
      await exchange(id, code).expect(200);
    });

    it("a code used twice ends the connection", async () => {
      const agent = await connect();
      await mcp(agent.access_token).expect(200);
      const again = await exchange(agent.id, agent.code).expect(400);
      expect(again.body.error).toBe("invalid_grant");
      await mcp(agent.access_token).expect(401);
      await refresh(agent.id, agent.refresh_token).expect(400);
    });

    it("two exchanges at once never both win", async () => {
      const id = await register();
      const { body } = await approve(admin, query(id)).expect(200);
      const results = await Promise.all(
        [1, 2, 3].map(() => exchange(id, codeOf(body.redirectTo))),
      );
      expect(
        results.filter((r) => r.status === 200).length,
      ).toBeLessThanOrEqual(1);
    });

    it("a code expires, and an unfinished connection is not listed", async () => {
      const id = await register();
      const { body } = await approve(admin, query(id)).expect(200);
      const code = codeOf(body.redirectTo);
      const connectionId = code.split(".")[0];
      const past = new Date(Date.now() - 1000);
      await prisma.oAuthCode.update({
        where: { connectionId },
        data: { expiresAt: past },
      });
      await prisma.agentConnection.update({
        where: { id: connectionId },
        data: { expiresAt: past },
      });
      await exchange(id, code).expect(400);
      const own = await http
        .get("/api/v1/agents/connections")
        .set(admin.auth)
        .expect(200);
      expect(own.body.map((c: { id: string }) => c.id)).not.toContain(
        connectionId,
      );
    });

    it("renews once per token; the replaced one ends the connection after the grace", async () => {
      const agent = await connect();
      const next = await refresh(agent.id, agent.refresh_token).expect(200);
      expect(next.body.refresh_token).not.toBe(agent.refresh_token);
      await mcp(next.body.access_token).expect(200);
      await refresh(await register(), next.body.refresh_token).expect(400);
      // A lost answer: the same token again, right away.
      const retry = await refresh(agent.id, agent.refresh_token).expect(200);
      await prisma.agentConnection.update({
        where: { id: agent.refresh_token.split(".")[0] },
        data: { rotatedAt: new Date(Date.now() - 61_000) },
      });
      await refresh(agent.id, agent.refresh_token).expect(400);
      await refresh(agent.id, retry.body.refresh_token).expect(400);
      await mcp(retry.body.access_token).expect(401);
    });

    it("stop when the person disconnects the app, or the app says so", async () => {
      const one = await connect();
      await http
        .delete(`/api/v1/agents/connections/${one.refresh_token.split(".")[0]}`)
        .set(admin.auth)
        .expect(204);
      await mcp(one.access_token).expect(401);
      await refresh(one.id, one.refresh_token).expect(400);

      const two = await connect();
      await http
        .post("/api/v1/oauth/revoke")
        .type("form")
        .send({ token: "garbage" })
        .expect(200);
      await http
        .post("/api/v1/oauth/revoke")
        .type("form")
        .send({ token: two.refresh_token })
        .expect(200);
      await mcp(two.access_token).expect(401);
    });

    it("answers a malformed request as OAuth does", async () => {
      const res = await token({ grant_type: "password" }).expect(400);
      expect(res.body.error).toBe("unsupported_grant_type");
      expect(res.headers["cache-control"]).toBe("no-store");
      await http.post("/api/v1/oauth/token").expect(400);
      await exchange("x", "y").expect(400);
      await refresh("x", "y").expect(400);
    });
  });

  describe("registration", () => {
    it.each([
      [undefined],
      [[]],
      [["http://evil.com/cb"]],
      [["javascript:alert(1)"]],
      [[CALLBACK, "evil://x"]],
    ])("refuses redirects %j", async (redirect_uris) => {
      const { body } = await http
        .post("/api/v1/oauth/register")
        .send({ client_name: "x", redirect_uris })
        .expect(400);
      expect(body.error).toMatch(/^invalid_(client_metadata|redirect_uri)$/);
    });

    it("is closed while the instance has agents off", async () => {
      const set = (agentsAllowed: boolean) =>
        prisma.instanceSettings.update({
          where: { id: 1 },
          data: { agentsAllowed },
        });
      await set(false);
      try {
        await http
          .post("/api/v1/oauth/register")
          .send({ redirect_uris: [CALLBACK] })
          .expect(403);
      } finally {
        await set(true);
      }
    });
  });
});
