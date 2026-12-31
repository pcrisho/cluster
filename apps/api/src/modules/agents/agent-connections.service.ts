import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { UserRole, type AgentConnection } from "@prisma/client";
import { randomBytes } from "crypto";
import { audit } from "../../common/audit.helper";
import type { ActorContext, AuthenticatedUser } from "../../common/decorators";
import { loadInstanceSettings } from "../../common/instance-settings";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { AuthUserService } from "../auth/auth-user.service";
import { AuthTokens, sha256 } from "../auth/auth-tokens";
import { SecurityMailService } from "../auth/security-mail.service";
import { AgentToolsRegistry } from "./agent-tools.registry";
import type {
  AgentGrantDto,
  CreateAgentTokenDto,
} from "./dto/agent-connection.dto";

const DAY_MS = 24 * 60 * 60_000;
const TOKEN_PREFIX = "cluster_pat_";
/** Live connections one person may have. */
const MAX_CONNECTIONS = 20;
/** `lastUsedAt` is written at most this often. */
const LAST_USED_EVERY_MS = 60_000;

const SUMMARY = {
  id: true,
  name: true,
  canWrite: true,
  allSpaces: true,
  spaceIds: true,
  createdAt: true,
  expiresAt: true,
  lastUsedAt: true,
} as const;

const live = () => ({ revokedAt: null, expiresAt: { gt: new Date() } });

/** What a person sees: an expired token stays until they remove it; a connection that lapsed, or was never finished, does not. */
const listed = () => ({
  revokedAt: null,
  OR: [{ clientId: null }, { expiresAt: { gt: new Date() } }],
});

/**
 * The agents people connect (docs/specs/mcp/know-agents). A connection is authentication state, not
 * tenant data, hence the system client. It never holds permissions of its own: every call loads the
 * person again and checks the switches and their capability.
 */
@Injectable()
export class AgentConnectionsService {
  constructor(
    private readonly prisma: SystemPrismaService,
    private readonly authUser: AuthUserService,
    private readonly registry: AgentToolsRegistry,
    private readonly securityMail: SecurityMailService,
    private readonly tokens: AuthTokens,
  ) {}

  /** 403 with the reason unless this person may have agents right now. */
  async assertMayConnect(user: AuthenticatedUser): Promise<void> {
    const [settings, org] = await Promise.all([
      loadInstanceSettings(this.prisma),
      this.prisma.organization.findUniqueOrThrow({
        where: { id: user.orgId },
        select: { agentsEnabled: true },
      }),
    ]);
    if (
      !settings.agentsAllowed ||
      !org.agentsEnabled ||
      user.isExternal ||
      this.registry.for(user).length === 0
    )
      throw new ForbiddenException({
        code: "AGENTS_DISABLED",
        message: "AI agents are turned off for this organization",
      });
    if (
      user.role !== UserRole.ADMIN &&
      !user.capabilities.includes("KNOW_AGENT_CONNECT")
    )
      throw new ForbiddenException({
        code: "AGENT_CONNECT_DENIED",
        message: "You do not have permission to connect AI agents",
      });
  }

  /** What the person may offer an agent. */
  async options(user: AuthenticatedUser) {
    await this.assertMayConnect(user);
    const toolsets = this.registry.for(user);
    const [canWrite, spaces] = await Promise.all([
      Promise.all(toolsets.map((t) => t.canWrite(user))),
      Promise.all(toolsets.map((t) => t.spaces(user))),
    ]);
    return { canWrite: canWrite.some(Boolean), spaces: spaces.flat() };
  }

  /** The stored form of a grant, refused when it goes beyond what the person can do. */
  async checkGrant(user: AuthenticatedUser, grant: AgentGrantDto) {
    const options = await this.options(user);
    if (grant.canWrite && !options.canWrite)
      throw new ForbiddenException({
        code: "AGENT_WRITE_DENIED",
        message: "You cannot give write access: you do not edit any space",
      });
    const readable = new Set(options.spaces.map((s) => s.id));
    if (grant.spaceIds?.some((id) => !readable.has(id)))
      throw new BadRequestException({
        code: "AGENT_SPACE_UNKNOWN",
        message: "One of the spaces does not exist or you cannot read it",
      });
    const count = await this.prisma.agentConnection.count({
      where: { userId: user.id, ...live() },
    });
    if (count >= MAX_CONNECTIONS)
      throw new ConflictException({
        code: "AGENT_LIMIT_REACHED",
        message: "You have too many connected agents; revoke one first",
      });
    return {
      canWrite: grant.canWrite,
      allSpaces: grant.spaceIds === null,
      spaceIds: grant.spaceIds ?? [],
    };
  }

  /** Creates a personal token. It is returned once and only its hash is kept. */
  async createToken(
    user: AuthenticatedUser,
    actor: ActorContext,
    dto: CreateAgentTokenDto,
  ) {
    const grant = await this.checkGrant(user, dto);
    const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
    const connection = await this.prisma.agentConnection.create({
      data: {
        ...grant,
        userId: user.id,
        name: dto.name,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + dto.expiresInDays * DAY_MS),
      },
      select: SUMMARY,
    });
    await this.recordConnected(actor, connection);
    return { token, connection };
  }

  /** Audits a new connection and tells the person by e-mail: a stolen session must not add one unnoticed. */
  async recordConnected(
    actor: ActorContext,
    connection: Pick<
      AgentConnection,
      "id" | "name" | "canWrite" | "allSpaces" | "spaceIds"
    >,
  ) {
    const { id, name, canWrite, allSpaces, spaceIds } = connection;
    await audit(this.prisma, {
      action: "AgentConnection.CREATE",
      actorId: actor.userId,
      organizationId: actor.orgId,
      entityType: "AgentConnection",
      entityId: id,
      newValues: { name, canWrite, spaceIds: allSpaces ? null : spaceIds },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    await this.securityMail.notify(actor.userId, "agentConnected", actor);
  }

  listOwn(userId: string) {
    return this.prisma.agentConnection.findMany({
      where: { userId, ...listed() },
      orderBy: { createdAt: "desc" },
      select: SUMMARY,
    });
  }

  /** Every connection of the organization, for its ADMINs. */
  listOrganization(orgId: string) {
    return this.prisma.agentConnection.findMany({
      where: { ...listed(), user: { organizationId: orgId } },
      orderBy: { createdAt: "desc" },
      // shortcut: the newest 500; page it when an organization gets close.
      take: 500,
      select: {
        ...SUMMARY,
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            avatarUrl: true,
          },
        },
      },
    });
  }

  /** A person revokes their own; an ADMIN, anyone's in the organization. */
  async revoke(user: AuthenticatedUser, actor: ActorContext, id: string) {
    const connection = await this.prisma.agentConnection.findFirst({
      where: {
        id,
        revokedAt: null,
        ...(user.role === UserRole.ADMIN
          ? { user: { organizationId: user.orgId } }
          : { userId: user.id }),
      },
      select: { name: true, userId: true },
    });
    if (!connection) throw new NotFoundException("Connection not found");
    await this.prisma.agentConnection.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
    await audit(this.prisma, {
      action: "AgentConnection.REVOKE",
      actorId: actor.userId,
      organizationId: actor.orgId,
      entityType: "AgentConnection",
      entityId: id,
      oldValues: { name: connection.name, userId: connection.userId },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
  }

  /**
   * The person behind a credential, with `agent` set: 401 when the credential is no longer good, 403
   * when the person may not have agents any more. Read from the database on every call.
   */
  async authenticate(credential: string | null): Promise<AuthenticatedUser> {
    const connection = credential && (await this.find(credential));
    if (
      !connection ||
      connection.revokedAt ||
      connection.expiresAt <= new Date()
    )
      throw new UnauthorizedException({
        code: "AGENT_CREDENTIAL_INVALID",
        message: "The credential is missing, expired or revoked",
      });
    const user = await this.authUser.load(connection.userId);
    await this.assertMayConnect(user);
    await this.touch(connection);
    return {
      ...user,
      agent: {
        connectionId: connection.id,
        name: connection.name,
        canWrite: connection.canWrite,
        spaceIds: connection.allSpaces ? null : connection.spaceIds,
      },
    };
  }

  private find(credential: string): Promise<AgentConnection | null> {
    if (credential.startsWith(TOKEN_PREFIX))
      return this.prisma.agentConnection.findUnique({
        where: { tokenHash: sha256(credential) },
      });
    const claims = this.tokens.verify(credential, ["mcp"]);
    return claims
      ? this.prisma.agentConnection.findUnique({ where: { id: claims.sid } })
      : Promise.resolve(null);
  }

  private async touch({ id, lastUsedAt }: AgentConnection) {
    const now = Date.now();
    if (lastUsedAt && now - lastUsedAt.getTime() < LAST_USED_EVERY_MS) return;
    await this.prisma.agentConnection.updateMany({
      where: { id },
      data: { lastUsedAt: new Date(now) },
    });
  }
}
