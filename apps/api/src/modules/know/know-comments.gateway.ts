import { Injectable } from "@nestjs/common";
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import { ModuleKey } from "@prisma/client";
import { Server, Socket } from "socket.io";
import { loadInstanceSettings } from "../../common/instance-settings";
import { withOrg } from "../../common/request-context";
import { PrismaService } from "../../prisma/prisma.service";
import { AuthUserService } from "../auth/auth-user.service";
import { SpaceAccessService } from "./space-access.service";

export type KnowCommentEvent =
  | "know:comment:created"
  | "know:comment:replied"
  | "know:comment:updated"
  | "know:comment:resolved"
  | "know:comment:deleted"
  | "know:comment:reacted";

const ROOM_PREFIX = "know:page:";
export const knowPageRoom = (pageId: string) => `${ROOM_PREFIX}${pageId}`;

/**
 * Authenticated per-page WebSocket rooms for KNOW comments.
 * Events are emitted exclusively to `know:page:<pageId>` (never `org:<orgId>`).
 */
@WebSocketGateway()
@Injectable()
export class KnowCommentsGateway {
  @WebSocketServer() server!: Server;

  constructor(
    private readonly authUser: AuthUserService,
    private readonly access: SpaceAccessService,
    private readonly prisma: PrismaService,
  ) {}

  @SubscribeMessage("know:page:join")
  async handleJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { pageId?: unknown } | undefined,
  ): Promise<{ ok: boolean }> {
    const pageId = typeof payload?.pageId === "string" ? payload.pageId : null;
    const userId = client.data?.userId as string | undefined;
    const sessionId = client.data?.sessionId as string | undefined;
    if (!pageId || !userId) return { ok: false };

    try {
      const user = await this.authUser.load(userId, sessionId);
      if (!user.modules.includes(ModuleKey.KNOW)) return { ok: false };

      const allowed = await withOrg(user.orgId, async () => {
        const [settings, org] = await Promise.all([
          loadInstanceSettings(this.prisma),
          this.prisma.organization.findUnique({
            where: { id: user.orgId },
            select: { knowCommentsEnabled: true },
          }),
        ]);
        if (!settings.knowCommentsAllowed || !org?.knowCommentsEnabled) {
          return false;
        }
        await this.access.requirePage(user, pageId, "READ");
        return true;
      });

      if (!allowed) return { ok: false };
      await client.join(knowPageRoom(pageId));
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }

  @SubscribeMessage("know:page:leave")
  async handleLeave(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { pageId?: unknown } | undefined,
  ): Promise<{ ok: boolean }> {
    const pageId = typeof payload?.pageId === "string" ? payload.pageId : null;
    if (!pageId) return { ok: false };
    await client.leave(knowPageRoom(pageId));
    return { ok: true };
  }

  emit(pageId: string, event: KnowCommentEvent, data: unknown) {
    this.server?.to(knowPageRoom(pageId)).emit(event, data);
  }

  /** Forces clients in this page room to leave and re-check access before rejoining. */
  async evictPage(pageId: string) {
    if (!this.server) return;
    const room = knowPageRoom(pageId);
    this.server.to(room).emit("know:page:recheck", { pageId });
    this.server.in(room).socketsLeave(room);
  }

  /** Forces clients in every active KNOW page room to leave and re-check access. */
  async evictAll() {
    const rooms = this.server?.sockets?.adapter?.rooms;
    if (!rooms) return;
    for (const roomName of rooms.keys()) {
      if (roomName.startsWith(ROOM_PREFIX)) {
        const pageId = roomName.slice(ROOM_PREFIX.length);
        await this.evictPage(pageId);
      }
    }
  }
}
