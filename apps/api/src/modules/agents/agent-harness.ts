import type { INestApplication } from "@nestjs/common";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import type { PrismaClient } from "@prisma/client";
import type { AddressInfo } from "net";
import request from "supertest";
import type { TestActor } from "../../test-helpers";

/** Turns both switches on for an organization with KNOW. */
export async function enableAgents(
  prisma: Pick<PrismaClient, "instanceSettings" | "organization">,
  ...orgIds: string[]
) {
  await prisma.instanceSettings.update({
    where: { id: 1 },
    data: { agentsAllowed: true },
  });
  await prisma.organization.updateMany({
    where: { id: { in: orgIds } },
    data: { agentsEnabled: true },
  });
}

export async function createToken(
  app: INestApplication,
  who: TestActor,
  grant: { canWrite?: boolean; spaceIds?: string[] | null } = {},
): Promise<{ token: string; id: string }> {
  const res = await request(app.getHttpServer())
    .post("/api/v1/agents/tokens")
    .set(who.auth)
    .send({
      name: "Test agent",
      canWrite: false,
      spaceIds: null,
      expiresInDays: 1,
      ...grant,
    })
    .expect(201);
  return { token: res.body.token, id: res.body.connection.id };
}

/** Address of the running app; the first call makes it listen. */
export async function baseUrl(app: INestApplication): Promise<string> {
  const server = app.getHttpServer();
  if (!server.listening) await app.listen(0, "127.0.0.1");
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** The official MCP client, connected with a credential. `call` returns the text and whether it is an error. */
export async function connectAgent(app: INestApplication, token: string) {
  const client = new Client({ name: "e2e", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(
      new URL(`${await baseUrl(app)}/api/v1/mcp`),
      { requestInit: { headers: { Authorization: `Bearer ${token}` } } },
    ),
  );
  return {
    client,
    tools: async () => (await client.listTools()).tools.map((t) => t.name),
    call: async (name: string, args: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: args });
      const [content] = result.content as { type: string; text: string }[];
      return { text: content.text, isError: result.isError === true };
    },
  };
}

export type TestAgent = Awaited<ReturnType<typeof connectAgent>>;
