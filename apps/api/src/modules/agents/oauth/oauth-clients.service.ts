import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
} from "@nestjs/common";
import type { OAuthClient } from "@prisma/client";
import { randomUUID } from "crypto";
import { z } from "zod";
import { loadInstanceSettings } from "../../../common/instance-settings";
import { SystemPrismaService } from "../../../prisma/system-prisma.service";
import { ClientDocuments, clientDocumentUrl } from "./client-documents";
import { oauthError } from "./oauth-error";
import { isAllowedRedirect } from "./oauth-redirects";

const DOCUMENT_TTL_MS = 24 * 60 * 60_000;

/** The parts of a client's metadata we use (RFC 7591); the rest is ignored. */
const clientMetadata = z.object({
  client_name: z.string().optional(),
  redirect_uris: z.array(z.string().max(2000)).min(1).max(20),
});

/** A name a stranger chose, made safe to show and store. */
const displayName = (name: string | undefined, fallback: string) =>
  (name ?? "")
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60)
    .trim() || fallback;

/** The apps that ask to connect: known by the address of their metadata document, or registered by themselves. */
@Injectable()
export class OAuthClientsService {
  private readonly logger = new Logger(OAuthClientsService.name);

  constructor(
    private readonly prisma: SystemPrismaService,
    private readonly documents: ClientDocuments,
  ) {}

  /** The client behind an id. Reads its document again after a day. */
  async resolve(clientId: string): Promise<OAuthClient> {
    const known = await this.prisma.oAuthClient.findUnique({
      where: { id: clientId },
    });
    const url = clientDocumentUrl(clientId);
    if (!url) {
      if (known) return known;
      throw unknownClient();
    }
    if (known?.fetchedAt && Date.now() - +known.fetchedAt < DOCUMENT_TTL_MS)
      return known;
    let document: unknown;
    try {
      document = await this.documents.fetch(url);
    } catch (error) {
      this.logger.warn(`Client document ${clientId}: ${String(error)}`);
      throw new BadGatewayException({
        code: "OAUTH_CLIENT_UNREACHABLE",
        message: "Could not read the app's details from its own address",
      });
    }
    const parsed = clientMetadata
      .extend({ client_id: z.literal(clientId) })
      .safeParse(document);
    if (!parsed.success) throw unknownClient();
    const data = {
      name: displayName(parsed.data.client_name, url.hostname),
      redirectUris: parsed.data.redirect_uris,
      fetchedAt: new Date(),
    };
    return this.prisma.oAuthClient.upsert({
      where: { id: clientId },
      create: { id: clientId, ...data },
      update: data,
    });
  }

  /** Dynamic registration (RFC 7591), for clients without a metadata document. */
  async register(body: unknown): Promise<OAuthClient> {
    if (!(await loadInstanceSettings(this.prisma)).agentsAllowed)
      throw oauthError("access_denied", "AI agents are turned off", 403);
    const parsed = clientMetadata.safeParse(body);
    if (!parsed.success)
      throw oauthError("invalid_client_metadata", "redirect_uris is missing");
    const { client_name, redirect_uris } = parsed.data;
    if (!redirect_uris.every(isAllowedRedirect))
      throw oauthError(
        "invalid_redirect_uri",
        "Only https, this computer or a known desktop app",
      );
    return this.prisma.oAuthClient.create({
      data: {
        id: `cluster_client_${randomUUID()}`,
        name: displayName(client_name, "MCP client"),
        redirectUris: redirect_uris,
      },
    });
  }
}

const unknownClient = () =>
  new BadRequestException({
    code: "OAUTH_CLIENT_UNKNOWN",
    message: "The app that asks to connect is not known",
  });
