import { randomUUID } from "crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import type { Readable } from "stream";
import { PrismaService } from "../../prisma/prisma.service";
import { StorageService } from "../storage/storage.service";
import type { AuthenticatedUser } from "../../common/decorators";
import { audit } from "../../common/audit.helper";
import { enabledFileGroups } from "../../common/file-groups";
import { loadInstanceSettings } from "../../common/instance-settings";
import {
  documentOwner,
  pageOwner,
  spaceOwner,
  type MediaOwner,
} from "../know/media-owner";
import { SpaceAccessService } from "../know/space-access.service";
import { orgKeyPrefix } from "../storage/file-url";
import { acceptFile } from "../storage/file-rules";
import { buildDocumentKey } from "./document.constants";
import { documentType, toDocumentDto, toVersionDto } from "./document-dto";

/**
 * Documents service — versioned file attachments that belong to
 * a KNOW page or a KNOW space (exactly one, enforced by a CHECK
 * constraint). SpaceAccessService decides who may read or write
 * them through their owner.
 *
 * Versioning model:
 *   - Each `Document` has 1..N `DocumentVersion` rows.
 *   - `Document.currentVersionId` points to the "live" version
 *     (i.e. the one rendered in the editor / tab).
 *   - Old versions are kept for restore + audit; only the
 *     `currentVersion` is exposed in the editor / tab.
 *   - Versions are immutable: to "modify" a file, you create a
 *     new version (the previous one stays in history).
 *
 * Deleting a document removes its rows and every stored version file.
 */
@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly access: SpaceAccessService,
  ) {}

  /** Upload rules of a KNOW file, with the code file groups the instance turned on. */
  private async accept(file: Express.Multer.File | undefined) {
    const settings = await loadInstanceSettings(this.prisma);
    return acceptFile("attachment", file, enabledFileGroups(settings));
  }

  // ── Create document (v1) ───────────────────────────────

  async createDocument(
    user: AuthenticatedUser,
    owner: MediaOwner,
    file: Express.Multer.File | undefined,
    note: string | undefined,
  ) {
    const { orgId, id: userId } = user;
    const accepted = await this.accept(file);

    await this.access.requireOwner(user, owner, "WRITE");

    const documentId = randomUUID();
    const versionId = randomUUID();
    const key = buildDocumentKey(
      orgId,
      documentId,
      versionId,
      accepted.extension,
    );

    // Upload to storage first; only create the DB row if upload
    // succeeds. (If the DB write fails, the stored object is
    // orphaned — a future GC can clean it up. We log it for now.)
    await this.storage.putObject(key, accepted.file);

    let created;
    try {
      created = await this.prisma.document.create({
        data: {
          id: documentId,
          pageId: owner.kind === "page" ? owner.id : null,
          spaceId: owner.kind === "space" ? owner.id : null,
          name: accepted.name,
          versionsCount: 1,
          createdById: userId,
          versions: {
            create: {
              id: versionId,
              version: 1,
              mimetype: accepted.mime,
              size: accepted.file.size,
              key,
              authorId: userId,
              note: note ?? null,
            },
          },
        },
        include: { versions: true },
      });
    } catch (err) {
      this.logger.error(
        `Failed to create document after the storage upload; orphan key=${key}: ${(err as Error).message}`,
      );
      throw err;
    }

    const v1 = created.versions[0];

    // Wire the currentVersion pointer. Done in a second
    // statement because the version row was just created and we
    // need its id.
    await this.prisma.document.update({
      where: { id: created.id },
      data: { currentVersionId: v1.id },
    });

    await audit(this.prisma, {
      action: "Document.CREATE",
      actorId: userId,
      organizationId: orgId,
      entityType: "Document",
      entityId: created.id,
      newValues: {
        pageId: created.pageId,
        spaceId: created.spaceId,
        name: created.name,
        version: 1,
        mimetype: v1.mimetype,
        size: v1.size,
      },
    });

    return toDocumentDto(created, v1);
  }

  /**
   * Every file of a space in one go: its own and its pages' (`pageId` says which), by name. Files
   * of drafts and archived pages only for those who edit, as in the page tree.
   */
  async listSpaceFiles(user: AuthenticatedUser, spaceId: string) {
    const pageWhere = await this.access.pageFilterForSpace(user, spaceId);
    const docs = await this.prisma.document.findMany({
      where: {
        OR: [{ spaceId }, { page: pageWhere }],
      },
      orderBy: [{ name: "asc" }, { createdAt: "asc" }],
      include: {
        currentVersion: {
          include: { author: { select: { firstName: true, lastName: true } } },
        },
      },
    });
    return docs.map((d) => ({
      ...toDocumentDto(d, d.currentVersion),
      updatedBy: d.currentVersion?.author ?? null,
    }));
  }

  /**
   * A document of the user's organization whose page or space they may use for this (404 if
   * they cannot see it). Writing needs EDIT on a page and MANAGE on a space.
   */
  private async documentFor(
    user: AuthenticatedUser,
    documentId: string,
    need: "READ" | "WRITE",
  ) {
    const doc = await this.prisma.document.findFirst({
      where: {
        id: documentId,
        OR: [
          { page: { space: { organizationId: user.orgId } } },
          { space: { organizationId: user.orgId } },
        ],
      },
      include: { currentVersion: true },
    });
    if (!doc) throw new NotFoundException("Document not found");
    await this.access.requireOwner(user, documentOwner(doc), need);
    return doc;
  }

  // ── List versions ───────────────────────────────────────

  /** One document with what the reader may do with it, for the viewer. */
  async getDocument(user: AuthenticatedUser, documentId: string) {
    const doc = await this.documentFor(user, documentId, "READ");
    const group = documentType(doc)?.group;
    return {
      ...toDocumentDto(doc, doc.currentVersion),
      canWrite: await this.access.canWriteOwner(user, documentOwner(doc)),
      /** False when its code group is off: it can be read, not edited. */
      formatEnabled:
        !group ||
        enabledFileGroups(await loadInstanceSettings(this.prisma)).includes(
          group,
        ),
    };
  }

  async listVersions(user: AuthenticatedUser, documentId: string) {
    // We piggy-back on getDocument for the access check.
    await this.documentFor(user, documentId, "READ");

    const versions = await this.prisma.documentVersion.findMany({
      where: { documentId },
      orderBy: { version: "desc" },
      include: {
        author: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    return versions;
  }

  // ── New version ─────────────────────────────────────────

  /**
   * Adds a version and makes it current. With `baseVersionId` (an edit made on that version) it
   * answers 409 when the current version is another one, so nobody overwrites a change they have
   * not seen.
   */
  async createVersion(
    user: AuthenticatedUser,
    documentId: string,
    file: Express.Multer.File | undefined,
    { note, baseVersionId }: { note?: string; baseVersionId?: string } = {},
  ) {
    const { orgId, id: userId } = user;
    const accepted = await this.accept(file);

    const doc = await this.documentFor(user, documentId, "WRITE");

    // The document keeps its name, so a version of another type would be served under the wrong one.
    if (accepted.type !== documentType(doc)) {
      throw new BadRequestException({
        code: "DOCUMENT_TYPE_MISMATCH",
        message: "The new version must be the same type as the file",
      });
    }

    const versionId = randomUUID();
    const key = buildDocumentKey(orgId, doc.id, versionId, accepted.extension);
    await this.storage.putObject(key, accepted.file);

    try {
      const newVersion = await this.prisma.$transaction(async (tx) => {
        // Locks the row: a simultaneous save waits here, then sees the version this one leaves current.
        const { count } = await tx.document.updateMany({
          where: {
            id: doc.id,
            ...(baseVersionId && { currentVersionId: baseVersionId }),
          },
          data: { versionsCount: { increment: 1 } },
        });
        if (count === 0) {
          throw new ConflictException({
            code: "DOCUMENT_CHANGED",
            message: "Someone saved another version of this file",
          });
        }
        const { versionsCount: version } = await tx.document.findUniqueOrThrow({
          where: { id: doc.id },
          select: { versionsCount: true },
        });
        const created = await tx.documentVersion.create({
          data: {
            id: versionId,
            documentId: doc.id,
            version,
            mimetype: accepted.mime,
            size: accepted.file.size,
            key,
            authorId: userId,
            note: note ?? null,
          },
        });
        await tx.document.update({
          where: { id: doc.id },
          data: { currentVersionId: versionId },
        });
        await audit(tx, {
          action: "DocumentVersion.CREATE",
          actorId: userId,
          organizationId: orgId,
          entityType: "DocumentVersion",
          entityId: versionId,
          newValues: {
            documentId: doc.id,
            version,
            mimetype: accepted.mime,
            size: accepted.file.size,
          },
        });
        return created;
      });
      return toVersionDto(doc.id, newVersion);
    } catch (err) {
      await this.storage
        .deleteFile(key)
        .catch((e: Error) =>
          this.logger.warn(`Orphan document file ${key}: ${e.message}`),
        );
      throw err;
    }
  }

  // ── Download specific version ───────────────────────────

  async openVersion(
    user: AuthenticatedUser,
    documentId: string,
    versionId: string,
  ): Promise<{ name: string; stream: Readable; contentType: string }> {
    const doc = await this.documentFor(user, documentId, "READ");

    const version = await this.prisma.documentVersion.findFirst({
      where: { id: versionId, documentId },
    });
    if (!version) throw new NotFoundException("Version not found");
    if (!version.key.startsWith(orgKeyPrefix(user.orgId))) {
      throw new ForbiddenException(
        "File not accessible from this organization",
      );
    }

    const file = await this.storage.getFileStream(version.key);
    return { name: doc.name, ...file };
  }

  // ── Restore specific version as current ────────────────

  async restoreVersion(
    user: AuthenticatedUser,
    documentId: string,
    versionId: string,
  ): Promise<{ id: string; currentVersionId: string }> {
    const { orgId, id: userId } = user;
    await this.documentFor(user, documentId, "WRITE");

    const version = await this.prisma.documentVersion.findFirst({
      where: { id: versionId, documentId },
    });
    if (!version) throw new NotFoundException("Version not found");

    const updated = await this.prisma.document.update({
      where: { id: documentId },
      data: { currentVersionId: versionId },
    });

    await audit(this.prisma, {
      action: "Document.UPDATE",
      actorId: userId,
      organizationId: orgId,
      entityType: "Document",
      entityId: documentId,
      oldValues: { currentVersionId: "(previous)" },
      newValues: { currentVersionId: versionId, version: version.version },
    });

    return { id: updated.id, currentVersionId: updated.currentVersionId ?? "" };
  }

  // ── Move to another page or the space root ─────────────

  /**
   * Gives the document another owner in the same space: a page, or the space itself when
   * `pageId` is null. Needs write access to both; the stored files stay where they are (their keys
   * do not name the owner).
   */
  async move(
    user: AuthenticatedUser,
    documentId: string,
    pageId: string | null,
  ) {
    const doc = await this.documentFor(user, documentId, "WRITE");
    const spaceId =
      doc.spaceId ??
      (
        await this.prisma.page.findUniqueOrThrow({
          where: { id: doc.pageId! },
          select: { spaceId: true },
        })
      ).spaceId;
    const to = pageId ? pageOwner(pageId) : spaceOwner(spaceId);
    // Unreadable target → 404, readable but not writable → 403, before saying where it is.
    await this.access.requireOwner(user, to, "WRITE");
    if (pageId) {
      const target = await this.prisma.page.findUniqueOrThrow({
        where: { id: pageId },
        select: { spaceId: true },
      });
      if (target.spaceId !== spaceId) {
        throw new BadRequestException({
          code: "DOCUMENT_MOVE_OTHER_SPACE",
          message: "A document can only move within its space",
        });
      }
    }

    const from = documentOwner(doc);
    if (from.kind === to.kind && from.id === to.id) {
      return toDocumentDto(doc, doc.currentVersion);
    }

    const ownerFields = (o: MediaOwner) => ({
      pageId: o.kind === "page" ? o.id : null,
      spaceId: o.kind === "space" ? o.id : null,
    });
    const moved = await this.prisma.document.update({
      where: { id: doc.id },
      data: ownerFields(to),
      include: { currentVersion: true },
    });

    await audit(this.prisma, {
      action: "Document.MOVE",
      actorId: user.id,
      organizationId: user.orgId,
      entityType: "Document",
      entityId: doc.id,
      oldValues: ownerFields(from),
      newValues: ownerFields(to),
    });

    return toDocumentDto(moved, moved.currentVersion);
  }

  // ── Delete ──────────────────────────────────────────────

  async remove(user: AuthenticatedUser, documentId: string): Promise<void> {
    const { orgId, id: userId } = user;
    const doc = await this.documentFor(user, documentId, "WRITE");

    const versions = await this.prisma.documentVersion.findMany({
      where: { documentId },
      select: { key: true },
    });
    await this.prisma.document.delete({ where: { id: documentId } });
    for (const { key } of versions) {
      try {
        await this.storage.deleteFile(key);
      } catch (err) {
        this.logger.warn(
          `Failed to delete document file ${key}: ${(err as Error).message}`,
        );
      }
    }

    await audit(this.prisma, {
      action: "Document.DELETE",
      actorId: userId,
      organizationId: orgId,
      entityType: "Document",
      entityId: documentId,
      oldValues: { name: doc.name },
    });
  }
}
