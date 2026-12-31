import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { isDeepStrictEqual } from "util";
import { Prisma, type Page } from "@prisma/client";
import { collectPageMentionIds, extractText } from "@cluster/editor-schema";
import { audit } from "../../common/audit.helper";
import type { AuthenticatedUser } from "../../common/decorators";
import { PrismaService } from "../../prisma/prisma.service";
import { CollabClient } from "../collab/collab.client";
import { assertPageContent } from "./know-validation";
import { pageDocumentName } from "./page-collab.provider";
import { SpaceAccessService } from "./space-access.service";
import { assertDocumentPage } from "./whiteboard-pages";

type VersionedPage = Pick<Page, "id" | "ydocRevision" | "title" | "content">;

const isUniqueClash = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

const labelTaken = () =>
  new ConflictException({
    code: "VERSION_LABEL_TAKEN",
    message: "This page already has a version with that name",
  });

@Injectable()
export class PageVersionsService {
  private readonly logger = new Logger(PageVersionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SpaceAccessService,
    private readonly collab: CollabClient,
  ) {}

  /**
   * The page as last saved. Once a page has a live document its edits reach the row a few seconds
   * late, so collab saves them first; without collab the version could miss what people just wrote.
   */
  private async savedPage(page: VersionedPage): Promise<VersionedPage> {
    if (page.ydocRevision === 0) return page;
    await this.collab.flush(pageDocumentName(page.id));
    return this.prisma.page.findUniqueOrThrow({ where: { id: page.id } });
  }

  /**
   * Stores the page's current title and content as its next version. Two
   * snapshots at once can pick the same number; the unique index rejects the
   * loser, which simply takes the following one. A label already taken is a 409 instead.
   */
  private async snapshot(
    page: VersionedPage,
    authorId: string,
    label: string | null,
  ) {
    for (let attempt = 0; ; attempt++) {
      if (label !== null) await this.assertLabelFree(page.id, label);
      const last = await this.prisma.pageVersion.aggregate({
        where: { pageId: page.id },
        _max: { version: true },
      });
      try {
        return await this.prisma.pageVersion.create({
          data: {
            pageId: page.id,
            title: page.title,
            content: (page.content ?? Prisma.JsonNull) as Prisma.InputJsonValue,
            authorId,
            version: (last._max.version ?? 0) + 1,
            label,
          },
        });
      } catch (err) {
        if (!isUniqueClash(err) || attempt >= 5) throw err;
      }
    }
  }

  private async assertLabelFree(pageId: string, label: string) {
    const taken = await this.prisma.pageVersion.count({
      where: { pageId, label },
    });
    if (taken > 0) throw labelTaken();
  }

  /** "Save version": a person names the page as it is now. Autosave never creates one. */
  async create(user: AuthenticatedUser, pageId: string, label: string) {
    const page = await this.access.requireEditablePage(user, pageId);
    assertDocumentPage(page);
    const version = await this.snapshot(
      await this.savedPage(page),
      user.id,
      label,
    );
    await this.auditCreated(user, pageId, version);
    return { success: true, data: version };
  }

  /** Puts, changes or (with `null`) takes off the label of a version. */
  async setLabel(
    user: AuthenticatedUser,
    pageId: string,
    versionId: string,
    label: string | null,
  ) {
    await this.access.requireEditablePage(user, pageId);
    const version = await this.prisma.pageVersion.findFirst({
      where: { id: versionId, pageId },
      select: { label: true },
    });
    if (!version) throw new NotFoundException("Version not found");

    const data = await this.prisma.pageVersion
      .update({
        where: { id: versionId },
        data: { label },
        omit: { content: true },
      })
      .catch((err: unknown) => {
        throw isUniqueClash(err) ? labelTaken() : err;
      });
    await audit(this.prisma, {
      action: "PageVersion.UPDATE",
      actorId: user.id,
      organizationId: user.orgId,
      entityType: "PageVersion",
      entityId: versionId,
      oldValues: { label: version.label },
      newValues: { label, pageId },
    });
    return { success: true, data };
  }

  /**
   * Keeps an unlabelled copy of the page as last saved, so what comes next can be undone. Nothing
   * is written when the latest version already holds the same title and body.
   */
  async keepCopy(user: AuthenticatedUser, page: VersionedPage) {
    const saved = await this.savedPage(page);
    const last = await this.prisma.pageVersion.findFirst({
      where: { pageId: page.id },
      orderBy: { version: "desc" },
      select: { title: true, content: true },
    });
    if (
      last?.title === saved.title &&
      isDeepStrictEqual(last.content, saved.content)
    )
      return null;
    return this.snapshot(saved, user.id, null);
  }

  /**
   * Keeps a copy of a page that was just published. Best-effort: the status change is already
   * done, so a collab that cannot flush or a failed snapshot (not the audit write) is logged and answered with `false`.
   */
  async saveOnPublish(user: AuthenticatedUser, page: VersionedPage) {
    let version;
    try {
      version = await this.keepCopy(user, page);
    } catch (err) {
      this.logger.warn(`Version on publish failed for page ${page.id}: ${err}`);
      return false;
    }
    // Not best-effort: a version that exists is audited, or the request fails.
    if (version) await this.auditCreated(user, page.id, version);
    return true;
  }

  private auditCreated(
    user: AuthenticatedUser,
    pageId: string,
    version: { id: string; version: number; label: string | null },
  ) {
    return audit(this.prisma, {
      action: "PageVersion.CREATE",
      actorId: user.id,
      organizationId: user.orgId,
      entityType: "PageVersion",
      entityId: version.id,
      newValues: { pageId, version: version.version, label: version.label },
    });
  }

  async list(user: AuthenticatedUser, pageId: string) {
    await this.access.requirePage(user, pageId, "EDIT");

    // Bodies stay out of the list; `get` returns one with its content.
    const versions = await this.prisma.pageVersion.findMany({
      where: { pageId },
      orderBy: { createdAt: "desc" },
      omit: { content: true },
      include: {
        author: { select: { id: true, firstName: true, lastName: true } },
      },
    });

    return { success: true, data: versions };
  }

  async get(user: AuthenticatedUser, pageId: string, versionId: string) {
    await this.access.requirePage(user, pageId, "EDIT");

    const version = await this.prisma.pageVersion.findFirst({
      where: { id: versionId, pageId },
      include: {
        author: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    if (!version) throw new NotFoundException("Version not found");

    return { success: true, data: version };
  }

  /**
   * Restoring keeps a copy of the current state first, so it can be undone from the history. A
   * live page gets the body through collab (editors see it arrive and can undo it); the title is
   * left as it is.
   */
  async restore(user: AuthenticatedUser, pageId: string, versionId: string) {
    const page = await this.access.requireEditablePage(user, pageId);
    assertDocumentPage(page);

    const version = await this.prisma.pageVersion.findFirst({
      where: { id: versionId, pageId },
    });
    if (!version) throw new NotFoundException("Version not found");
    // Versions saved before the schema rules existed may no longer be valid.
    assertPageContent(version.content, user.orgId);

    await this.keepCopy(user, page);
    const restored =
      page.ydocRevision === 0
        ? await this.prisma.page.update({
            where: { id: pageId },
            data: {
              title: version.title,
              content: (version.content ??
                Prisma.JsonNull) as Prisma.InputJsonValue,
              searchText: extractText(version.content),
              linkedPageIds: [...collectPageMentionIds(version.content)],
            },
          })
        : await this.replaceLive(pageId, version.content);

    await audit(this.prisma, {
      action: "Page.UPDATE",
      actorId: user.id,
      organizationId: user.orgId,
      entityType: "Page",
      entityId: pageId,
      newValues: { restoredVersion: version.label ?? version.version },
    });

    return { success: true, data: restored };
  }

  private async replaceLive(pageId: string, body: Prisma.JsonValue) {
    await this.collab.replace(pageDocumentName(pageId), body);
    return this.prisma.page.findUniqueOrThrow({ where: { id: pageId } });
  }
}
