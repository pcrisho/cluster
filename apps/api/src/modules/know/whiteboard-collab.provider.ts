import {
  Injectable,
  NotFoundException,
  OnModuleInit,
  UnprocessableEntityException,
} from "@nestjs/common";
import { AccessRole, ModuleKey, Prisma } from "@prisma/client";
import {
  assertValidWhiteboardScene,
  extractWhiteboardText,
  InvalidWhiteboardError,
} from "@cluster/editor-schema";
import type { AuthenticatedUser } from "../../common/decorators";
import { PrismaService } from "../../prisma/prisma.service";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { roleAtLeast } from "../org/access-role";
import { CollabRegistry } from "../collab/collab.registry";
import type {
  CollabDocumentProvider,
  CollabFields,
  CollabMode,
  CollabStoreInput,
} from "../collab/collab.types";
import { SpaceAccessService } from "./space-access.service";
import { pageSearchText } from "./whiteboard-pages";

/** Same limit as page titles: the title of a WHITEBOARD page is its board's live title. */
const MAX_TITLE_LENGTH = 200;

/**
 * Collaborative editing of whiteboards (`know.whiteboard:<id>`). The scene travels in `body`;
 * access follows the page the board belongs to (SpaceAccessService), never user.role.
 */
@Injectable()
export class WhiteboardCollabProvider
  implements CollabDocumentProvider, OnModuleInit
{
  readonly kind = "know.whiteboard";
  readonly module = ModuleKey.KNOW;

  constructor(
    private readonly prisma: PrismaService,
    private readonly system: SystemPrismaService,
    private readonly access: SpaceAccessService,
    private readonly registry: CollabRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async organizationOf(id: string): Promise<string | null> {
    const board = await this.system.whiteboard.findUnique({
      where: { id },
      select: { organizationId: true },
    });
    return board?.organizationId ?? null;
  }

  async authorize(user: AuthenticatedUser, id: string): Promise<CollabMode> {
    const board = await this.prisma.whiteboard.findFirst({
      where: { id, organizationId: user.orgId },
      select: { pageId: true },
    });
    if (!board) throw new NotFoundException("Whiteboard not found");
    const { role } = await this.access.requirePage(user, board.pageId, "READ");
    return roleAtLeast(role, AccessRole.EDITOR) ? "WRITE" : "READ";
  }

  async load(id: string): Promise<{
    ydoc: Buffer | null;
    revision: number;
    fields: CollabFields;
  } | null> {
    const board = await this.prisma.whiteboard.findUnique({
      where: { id },
      omit: { ydoc: false },
      include: { page: { select: { title: true } } },
    });
    if (!board) return null;
    return {
      ydoc: board.ydoc ? Buffer.from(board.ydoc) : null,
      revision: board.ydocRevision,
      fields: {
        body: board.scene,
        title: board.isStandalone ? board.page.title : board.title,
      },
    };
  }

  /** Raw SQL: only the first writer gets a row count of 1, and opening a board is not an edit. */
  async seed(id: string, ydoc: Buffer): Promise<boolean> {
    const seeded = await this.prisma.$executeRaw`
      UPDATE "whiteboards" SET "ydoc" = ${ydoc}, "ydocRevision" = 1 WHERE "id" = ${id} AND "ydoc" IS NULL`;
    if (seeded === 1) return true;
    const exists = await this.prisma.whiteboard.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!exists) throw new NotFoundException("Whiteboard not found");
    return false;
  }

  async store(id: string, input: CollabStoreInput): Promise<boolean> {
    const board = await this.prisma.whiteboard.findUnique({
      where: { id },
      select: { pageId: true, isStandalone: true, organizationId: true },
    });
    if (!board) return false;
    const { body: scene, title } = input.fields;
    assertValidFields(scene, title);

    const members = await this.prisma.user.findMany({
      where: {
        id: { in: input.editors },
        organizationId: board.organizationId,
      },
      select: { id: true },
    });
    const memberIds = new Set(members.map((m) => m.id));
    const lastEditor = [...input.editors]
      .reverse()
      .find((editor) => memberIds.has(editor));

    const { count } = await this.prisma.whiteboard.updateMany({
      where: { id },
      data: {
        ydoc: new Uint8Array(input.ydoc),
        ydocRevision: { increment: 1 },
        scene: scene as Prisma.InputJsonValue,
        title,
        searchText: extractWhiteboardText(scene),
        ...(lastEditor ? { lastEditedById: lastEditor } : {}),
      },
    });
    if (count !== 1) return false;

    // The page shows this board: its search text (and, for a whiteboard page, its title) follow.
    const page = await this.prisma.page.findUnique({
      where: { id: board.pageId },
      select: { content: true },
    });
    if (!page) return true;
    await this.prisma.page.update({
      where: { id: board.pageId },
      data: {
        searchText: await pageSearchText(
          this.prisma,
          board.pageId,
          page.content,
        ),
        ...(board.isStandalone
          ? { title, ...(lastEditor ? { lastEditedById: lastEditor } : {}) }
          : {}),
      },
    });
    return true;
  }
}

/** Bad content is a 422: collab keeps the last good state and closes the author's session. */
function assertValidFields(scene: unknown, title: unknown): void {
  if (
    typeof title !== "string" ||
    title.length > MAX_TITLE_LENGTH ||
    /[\r\n]/.test(title)
  ) {
    throw new UnprocessableEntityException(
      `title must be one line of at most ${MAX_TITLE_LENGTH} characters`,
    );
  }
  try {
    assertValidWhiteboardScene(scene);
  } catch (error) {
    if (error instanceof InvalidWhiteboardError)
      throw new UnprocessableEntityException(error.message);
    throw error;
  }
}
