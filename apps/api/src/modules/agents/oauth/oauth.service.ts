import { BadRequestException, Injectable } from "@nestjs/common";
import type { AgentConnection, OAuthClient } from "@prisma/client";
import { createHash, randomUUID } from "crypto";
import type {
  ActorContext,
  AuthenticatedUser,
} from "../../../common/decorators";
import { SystemPrismaService } from "../../../prisma/system-prisma.service";
import {
  AuthTokens,
  newRefreshToken,
  parseRefreshToken,
} from "../../auth/auth-tokens";
import { AgentConnectionsService } from "../agent-connections.service";
import { mcpUrl, webUrl } from "../agent-urls";
import type { AgentGrantDto } from "../dto/agent-connection.dto";
import type { OAuthRequestDto } from "../dto/oauth-request.dto";
import { OAuthClientsService } from "./oauth-clients.service";
import { oauthError } from "./oauth-error";
import { matchesRedirect, redirectTarget } from "./oauth-redirects";

const DAY_MS = 24 * 60 * 60_000;
const CODE_MS = 60_000;
const ACCESS_SECONDS = 60 * 60;
/** A connection nobody uses ends after this; each renewal extends it. */
const IDLE_MS = 90 * DAY_MS;
/** And ends for good after this, as the longest personal token. */
const ABSOLUTE_MS = 365 * DAY_MS;
/** The renewal token just replaced still works this long: the answer may have been lost on its way. */
const ROTATION_GRACE_MS = 60_000;

export const READ_SCOPE = "know:read";
export const WRITE_SCOPE = "know:write";

const sameUrl = (a: string, b: string) =>
  a.replace(/\/+$/, "") === b.replace(/\/+$/, "");

/** OAuth 2.1 for AI agents (docs/specs/mcp/know-agents R-13 to R-15): consent, one-use codes and rotating renewal tokens. */
@Injectable()
export class OAuthService {
  constructor(
    private readonly prisma: SystemPrismaService,
    private readonly connections: AgentConnectionsService,
    private readonly clients: OAuthClientsService,
    private readonly tokens: AuthTokens,
  ) {}

  /** What the consent page shows. Nothing here redirects: a request we do not trust stays on our page. */
  async review(user: AuthenticatedUser, request: OAuthRequestDto) {
    const options = await this.connections.options(user);
    const client = await this.check(request);
    return {
      client: { name: client.name },
      target: redirectTarget(request.redirect_uri),
      wantsWrite: (request.scope ?? "").split(" ").includes(WRITE_SCOPE),
      denyUrl: this.answer(request, { error: "access_denied" }),
      ...options,
    };
  }

  /** The person said yes: a connection that only its one-use code can start. */
  async approve(
    user: AuthenticatedUser,
    actor: ActorContext,
    request: OAuthRequestDto,
    chosen: AgentGrantDto,
  ) {
    const grant = await this.connections.checkGrant(user, chosen);
    const client = await this.check(request);
    const id = randomUUID();
    const code = newRefreshToken(id);
    const expiresAt = new Date(Date.now() + CODE_MS);
    const connection = await this.prisma.agentConnection.create({
      data: {
        ...grant,
        id,
        userId: user.id,
        name: client.name,
        clientId: client.id,
        // Extended when the code is exchanged; a code nobody uses leaves nothing alive.
        expiresAt,
        code: {
          create: {
            codeHash: code.hash,
            redirectUri: request.redirect_uri,
            codeChallenge: request.code_challenge,
            expiresAt,
          },
        },
      },
    });
    await this.connections.recordConnected(actor, connection);
    return { redirectTo: this.answer(request, { code: code.token }) };
  }

  async token(body: Record<string, unknown>) {
    const text = (key: string) =>
      typeof body[key] === "string" ? body[key] : "";
    const resource = text("resource");
    if (resource && !sameUrl(resource, mcpUrl()))
      throw oauthError("invalid_request", "Unknown resource");
    switch (body.grant_type) {
      case "authorization_code":
        return this.exchange(
          text("code"),
          text("client_id"),
          text("redirect_uri"),
          text("code_verifier"),
        );
      case "refresh_token":
        return this.refresh(text("refresh_token"), text("client_id"));
      default:
        throw oauthError("unsupported_grant_type", "Unsupported grant type");
    }
  }

  private async exchange(
    token: string,
    clientId: string,
    redirectUri: string,
    verifier: string,
  ) {
    const invalid = oauthError(
      "invalid_grant",
      "The code is not valid; start again",
    );
    const parsed = parseRefreshToken(token);
    const code =
      parsed &&
      (await this.prisma.oAuthCode.findUnique({
        where: { connectionId: parsed.sid },
        include: { connection: true },
      }));
    if (!code || code.codeHash !== parsed.hash) throw invalid;
    const { connection } = code;
    if (code.usedAt) {
      // Someone holds a copy of a code already spent: neither copy may go on.
      await this.end(connection.id);
      throw invalid;
    }
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    if (
      connection.revokedAt ||
      code.expiresAt <= new Date() ||
      connection.clientId !== clientId ||
      // OAuth 2.1 no longer sends it here; PKCE already ties the code to the app.
      (redirectUri && code.redirectUri !== redirectUri) ||
      code.codeChallenge !== challenge
    )
      throw invalid;
    const { count } = await this.prisma.oAuthCode.updateMany({
      where: { connectionId: connection.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (count === 0) {
      await this.end(connection.id);
      throw invalid;
    }
    const next = newRefreshToken(connection.id);
    const started = await this.prisma.agentConnection.updateMany({
      where: { id: connection.id, revokedAt: null },
      data: { refreshHash: next.hash, expiresAt: this.expiry(connection) },
    });
    if (started.count === 0) throw invalid;
    return this.answerTokens(connection, next.token);
  }

  /** Rotation as in SessionService: a replaced token that comes back after the grace ends the connection. */
  private async refresh(
    token: string,
    clientId: string,
    retried = false,
  ): Promise<ReturnType<OAuthService["answerTokens"]>> {
    const invalid = oauthError(
      "invalid_grant",
      "The connection ended; connect again",
    );
    const parsed = parseRefreshToken(token);
    const connection =
      parsed &&
      (await this.prisma.agentConnection.findUnique({
        where: { id: parsed.sid },
      }));
    if (
      !connection ||
      connection.revokedAt ||
      connection.expiresAt <= new Date() ||
      connection.clientId !== clientId
    )
      throw invalid;
    const current = connection.refreshHash === parsed.hash;
    if (!current) {
      if (connection.previousRefreshHash !== parsed.hash) throw invalid;
      if (Date.now() - +connection.rotatedAt! > ROTATION_GRACE_MS) {
        await this.end(connection.id);
        throw invalid;
      }
    }
    const next = newRefreshToken(connection.id);
    const { count } = await this.prisma.agentConnection.updateMany({
      where: {
        id: connection.id,
        revokedAt: null,
        ...(current
          ? { refreshHash: parsed.hash }
          : { previousRefreshHash: parsed.hash }),
      },
      data: {
        refreshHash: next.hash,
        expiresAt: this.expiry(connection),
        ...(current && {
          previousRefreshHash: parsed.hash,
          rotatedAt: new Date(),
        }),
      },
    });
    if (count === 0) {
      if (retried) throw invalid;
      return this.refresh(token, clientId, true);
    }
    return this.answerTokens(connection, next.token);
  }

  /** RFC 7009: the app says the person disconnected it. Always succeeds, whatever the token was. */
  async revoke(token: unknown): Promise<void> {
    const parsed = parseRefreshToken(token);
    if (!parsed) return;
    await this.prisma.agentConnection.updateMany({
      where: {
        id: parsed.sid,
        revokedAt: null,
        OR: [
          { refreshHash: parsed.hash },
          { previousRefreshHash: parsed.hash },
        ],
      },
      data: { revokedAt: new Date() },
    });
  }

  private async check(request: OAuthRequestDto): Promise<OAuthClient> {
    if (!sameUrl(request.resource, mcpUrl()))
      throw new BadRequestException({
        code: "OAUTH_RESOURCE_UNKNOWN",
        message: "The app asks for another address than this server's",
      });
    const client = await this.clients.resolve(request.client_id);
    if (!matchesRedirect(request.redirect_uri, client.redirectUris))
      throw new BadRequestException({
        code: "OAUTH_REDIRECT_UNKNOWN",
        message: "The app wants the answer at an address it did not register",
      });
    return client;
  }

  /** The address that takes the person back to the app, naming who answers (`iss`, RFC 9207). */
  private answer(request: OAuthRequestDto, params: Record<string, string>) {
    const url = new URL(request.redirect_uri);
    for (const [key, value] of Object.entries(params))
      url.searchParams.set(key, value);
    if (request.state !== undefined)
      url.searchParams.set("state", request.state);
    url.searchParams.set("iss", webUrl());
    return url.href;
  }

  private answerTokens(connection: AgentConnection, refreshToken: string) {
    return {
      access_token: this.tokens.sign(
        "mcp",
        { sub: connection.userId, sid: connection.id },
        ACCESS_SECONDS,
      ),
      token_type: "Bearer",
      expires_in: ACCESS_SECONDS,
      refresh_token: refreshToken,
      scope: connection.canWrite ? `${READ_SCOPE} ${WRITE_SCOPE}` : READ_SCOPE,
    };
  }

  private expiry(connection: AgentConnection) {
    return new Date(
      Math.min(Date.now() + IDLE_MS, +connection.createdAt + ABSOLUTE_MS),
    );
  }

  private end(id: string) {
    return this.prisma.agentConnection.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
