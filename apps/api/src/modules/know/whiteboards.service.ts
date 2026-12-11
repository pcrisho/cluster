import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { Response } from "express";
import { pipeline } from "stream/promises";
import { bestEffort } from "../../common/best-effort";
import type { AuthenticatedUser } from "../../common/decorators";
import { PrismaService } from "../../prisma/prisma.service";
import { CollabClient } from "../collab/collab.client";
import { acceptFile } from "../storage/file-rules";
import { StorageService } from "../storage/storage.service";
import type {
  CreateWhiteboardDto,
  WhiteboardPreviewDto,
} from "./dto/whiteboard.dto";
import { SpaceAccessService } from "./space-access.service";
import { InvalidSvgError, sanitizeSvg } from "./svg-sanitize";
import {
  assertDocumentPage,
  whiteboardDocumentName,
  whiteboardFolder,
} from "./whiteboard-pages";

/** Images pasted on a board: raster only (an SVG could carry script), at most 10 MB. */
export const WHITEBOARD_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
const WHITEBOARD_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);
/** Served board objects never run as documents on the API origin. */
const SANDBOX_HEADERS = {
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  "X-Content-Type-Options": "nosniff",
};

type Need = "READ" | "EDIT";

/** Whiteboards of KNOW pages: embedded boards, pasted images and previews. Access follows the page. */
@Injectable()
export class WhiteboardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SpaceAccessService,
    private readonly storage: StorageService,
    private readonly collab: CollabClient,
  ) {}

  /** A board the user may use at this level; another organization's or an unreadable page's look missing. */
  async requireBoard(user: AuthenticatedUser, id: string, need: Need) {
    const board = await this.prisma.whiteboard.findFirst({
      where: { id, organizationId: user.orgId },
      select: {
        id: true,
        pageId: true,
        isStandalone: true,
        previewLightKey: true,
        previewDarkKey: true,
        previewRevision: true,
      },
    });
    if (!board) throw new NotFoundException("Whiteboard not found");
    await this.access.requirePage(user, board.pageId, need);
    return board;
  }

  async createEmbedded(
    user: AuthenticatedUser,
    pageId: string,
    dto: CreateWhiteboardDto,
  ) {
    await this.access.requirePage(user, pageId, "EDIT");
    const page = await this.prisma.page.findUniqueOrThrow({
      where: { id: pageId },
      select: { kind: true },
    });
    assertDocumentPage(page);
    const board = await this.prisma.whiteboard.create({
      data: {
        pageId,
        title: dto.title?.trim() ?? "",
        createdById: user.id,
      },
    });
    return {
      success: true,
      data: {
        id: board.id,
        pageId,
        title: board.title,
        previewRevision: board.previewRevision,
      },
    };
  }

  async get(user: AuthenticatedUser, id: string) {
    await this.requireBoard(user, id, "READ");
    const board = await this.prisma.whiteboard.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        pageId: true,
        isStandalone: true,
        title: true,
        scene: true,
        previewRevision: true,
        updatedAt: true,
      },
    });
    return { success: true, data: board };
  }

  /** Stores a pasted image once per Excalidraw file id; sending the same id again returns the stored one. */
  async uploadAsset(
    user: AuthenticatedUser,
    id: string,
    fileId: string,
    upload: Express.Multer.File | undefined,
  ) {
    if (upload && upload.size > WHITEBOARD_IMAGE_MAX_BYTES)
      // Not a PayloadTooLargeException: FileUpload's interceptor would rewrite it with the 20 MB image limit.
      throw new HttpException(
        {
          code: "WHITEBOARD_IMAGE_TOO_LARGE",
          message: "Images on a whiteboard can be at most 10 MB",
          params: { maxMb: 10 },
        },
        HttpStatus.PAYLOAD_TOO_LARGE,
      );
    const { file, mime, extension } = await acceptFile("image", upload);
    if (!WHITEBOARD_IMAGE_TYPES.has(mime))
      throw new BadRequestException({
        code: "WHITEBOARD_IMAGE_TYPE_UNSUPPORTED",
        message: "Only PNG, JPEG, WebP and GIF images can go on a whiteboard",
      });
    await this.requireBoard(user, id, "EDIT");

    const existing = await this.asset(id, fileId);
    if (existing) return { success: true, data: assetDto(existing) };
    const key = `${whiteboardFolder(user.orgId, id)}assets/${fileId}.${extension}`;
    await this.storage.putObject(key, file);
    try {
      const row = await this.prisma.whiteboardAsset.create({
        data: {
          whiteboardId: id,
          fileId,
          mimetype: mime,
          size: file.size,
          key,
          createdById: user.id,
        },
      });
      return { success: true, data: assetDto(row) };
    } catch (error) {
      // Two tabs of the same person sent the same file at once.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const row = await this.asset(id, fileId);
        if (row) return { success: true, data: assetDto(row) };
      }
      throw error;
    }
  }

  async sendAsset(
    user: AuthenticatedUser,
    id: string,
    fileId: string,
    res: Response,
  ) {
    await this.requireBoard(user, id, "READ");
    const row = await this.asset(id, fileId);
    if (!row) throw new NotFoundException("File not found");
    await this.send(
      row.key,
      row.mimetype,
      "private, max-age=31536000, immutable",
      res,
    );
  }

  async putPreview(
    user: AuthenticatedUser,
    id: string,
    dto: WhiteboardPreviewDto,
  ) {
    await this.requireBoard(user, id, "EDIT");
    let light: string;
    let dark: string;
    try {
      light = sanitizeSvg(dto.lightSvg);
      dark = sanitizeSvg(dto.darkSvg);
    } catch (error) {
      if (error instanceof InvalidSvgError)
        throw new BadRequestException({
          code: "WHITEBOARD_PREVIEW_INVALID",
          message: error.message,
        });
      throw error;
    }
    const folder = whiteboardFolder(user.orgId, id);
    const keys = {
      previewLightKey: `${folder}preview-light.svg`,
      previewDarkKey: `${folder}preview-dark.svg`,
    };
    await Promise.all([
      this.putSvg(keys.previewLightKey, light),
      this.putSvg(keys.previewDarkKey, dark),
    ]);
    const board = await this.prisma.whiteboard.update({
      where: { id },
      data: { ...keys, previewRevision: { increment: 1 } },
      select: { previewRevision: true },
    });
    return { success: true, data: { previewRevision: board.previewRevision } };
  }

  /** The `v` the client asks for matches the stored revision: the URL is immutable. */
  async sendPreview(
    user: AuthenticatedUser,
    id: string,
    theme: "light" | "dark",
    version: string | undefined,
    res: Response,
  ) {
    const board = await this.requireBoard(user, id, "READ");
    const key = theme === "dark" ? board.previewDarkKey : board.previewLightKey;
    if (!key) throw new NotFoundException("Preview not found");
    const current = version === String(board.previewRevision);
    await this.send(
      key,
      "image/svg+xml",
      current ? "private, max-age=31536000, immutable" : "private, no-cache",
      res,
    );
  }

  /** Removes the objects of these boards (their rows are already gone) and ends their live sessions. */
  removeBoards(orgId: string, ids: string[]) {
    return Promise.all(
      ids.flatMap((id) => [
        bestEffort(`delete files of whiteboard ${id}`, () =>
          this.storage.deletePrefix(whiteboardFolder(orgId, id)),
        ),
        bestEffort("collab close", () =>
          this.collab.close(whiteboardDocumentName(id)),
        ),
      ]),
    );
  }

  private asset(whiteboardId: string, fileId: string) {
    return this.prisma.whiteboardAsset.findUnique({
      where: { whiteboardId_fileId: { whiteboardId, fileId } },
    });
  }

  private putSvg(key: string, svg: string) {
    const buffer = Buffer.from(svg);
    return this.storage.putObject(key, {
      buffer,
      size: buffer.length,
      mimetype: "image/svg+xml",
    } as Express.Multer.File);
  }

  private async send(
    key: string,
    contentType: string,
    cacheControl: string,
    res: Response,
  ) {
    const size = await this.storage.fileSize(key);
    const { stream } = await this.storage.getFileStream(key);
    res.set({
      ...SANDBOX_HEADERS,
      "Content-Type": contentType,
      "Content-Length": String(size),
      "Cache-Control": cacheControl,
    });
    await pipeline(stream, res).catch(() => undefined);
  }
}

function assetDto(row: { fileId: string; mimetype: string; size: number }) {
  return { fileId: row.fileId, mimetype: row.mimetype, size: row.size };
}
