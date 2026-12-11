import { INestApplication } from "@nestjs/common";
import type { AddressInfo } from "net";
import request from "supertest";
import { io, type Socket } from "socket.io-client";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { createActor, createTestApp, type TestActor } from "../../test-helpers";

describe("KNOW page comments WebSocket (e2e)", () => {
  let app: INestApplication;
  let url: string;
  let prisma: SystemPrismaService;
  let admin: TestActor;
  let viewer: TestActor;
  let outsider: TestActor;
  let spaceId: string;
  let pageId: string;
  const openSockets: Socket[] = [];

  beforeAll(async () => {
    app = await createTestApp();
    await app.listen(0);
    url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    prisma = app.get(SystemPrismaService);

    await prisma.instanceSettings.upsert({
      where: { id: 1 },
      create: { knowCommentsAllowed: true },
      update: { knowCommentsAllowed: true },
    });

    admin = await createActor(app, "ws-admin", "ADMIN");
    viewer = await createActor(app, "ws-viewer", "COLLABORATOR", admin.orgId);
    outsider = await createActor(app, "ws-outsider", "ADMIN");

    const spaceRes = await request(app.getHttpServer())
      .post("/api/v1/know/spaces")
      .set(admin.auth)
      .send({ name: "Realtime Space", restricted: false })
      .expect(201);
    spaceId = spaceRes.body.data.id;

    const pageRes = await request(app.getHttpServer())
      .post(`/api/v1/know/spaces/${spaceId}/pages`)
      .set(admin.auth)
      .send({ title: "Live Comments Page", status: "PUBLISHED" })
      .expect(201);
    pageId = pageRes.body.data.id;
  });

  afterAll(async () => {
    openSockets.forEach((s) => s.close());
    await app.close();
  });

  function connect(token: string): Promise<Socket> {
    const socket = io(url, {
      auth: { token },
      transports: ["websocket"],
      reconnection: false,
    });
    openSockets.push(socket);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("connect timeout")),
        4000,
      );
      socket.on("connect", () => {
        // Give WsGateway.handleConnection a moment to attach client.data
        setTimeout(() => {
          clearTimeout(timer);
          resolve(socket);
        }, 150);
      });
      socket.on("connect_error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  function joinPage(
    socket: Socket,
    targetPageId: string,
  ): Promise<{ ok: boolean }> {
    return new Promise((resolve) => {
      socket.emit(
        "know:page:join",
        { pageId: targetPageId },
        (res: { ok: boolean }) => {
          resolve(res);
        },
      );
    });
  }

  it("allows authorized viewers to join and receive live events while rejecting cross-org sockets, and evicts on restriction", async () => {
    const viewerSock = await connect(viewer.token);
    const outsiderSock = await connect(outsider.token);

    expect(await joinPage(viewerSock, pageId)).toEqual({ ok: true });
    expect(await joinPage(outsiderSock, pageId)).toEqual({ ok: false });

    const viewerEvents: unknown[] = [];
    const outsiderEvents: unknown[] = [];
    const rechecks: unknown[] = [];
    viewerSock.on("know:comment:created", (e) => viewerEvents.push(e));
    outsiderSock.on("know:comment:created", (e) => outsiderEvents.push(e));
    viewerSock.on("know:page:recheck", (e) => rechecks.push(e));

    // Admin creates a comment -> viewer gets event, outsider does not
    await request(app.getHttpServer())
      .post(`/api/v1/know/pages/${pageId}/comments`)
      .set(admin.auth)
      .send({ body: "Live ping 1" })
      .expect(201);

    await new Promise((r) => setTimeout(r, 200));
    expect(viewerEvents).toHaveLength(1);
    expect(outsiderEvents).toHaveLength(0);

    // Admin restricts the page -> viewer gets recheck and is evicted from the room
    await request(app.getHttpServer())
      .patch(`/api/v1/know/pages/${pageId}/access`)
      .set(admin.auth)
      .send({ restricted: true })
      .expect(200);

    await new Promise((r) => setTimeout(r, 200));
    expect(rechecks.length).toBeGreaterThanOrEqual(1);

    // Viewer cannot rejoin restricted page
    expect(await joinPage(viewerSock, pageId)).toEqual({ ok: false });

    // Subsequent comments do NOT leak to evicted viewer socket
    await request(app.getHttpServer())
      .post(`/api/v1/know/pages/${pageId}/comments`)
      .set(admin.auth)
      .send({ body: "Secret after restriction" })
      .expect(201);

    await new Promise((r) => setTimeout(r, 200));
    expect(viewerEvents).toHaveLength(1);
  });
});
