import { BadRequestException, Injectable } from "@nestjs/common";
import {
  appendMarkdown,
  editMarkdown,
  EMPTY_DOC,
  MarkdownEditError,
  MarkdownImportError,
  replaceSection,
  type MarkdownEdit,
} from "@cluster/editor-schema";
import { audit } from "../../../common/audit.helper";
import type { AuthenticatedUser } from "../../../common/decorators";
import { PrismaService } from "../../../prisma/prisma.service";
import { CollabClient, contentChanged } from "../../collab/collab.client";
import { assertPageContent } from "../know-validation";
import { pageDocumentName } from "../page-collab.provider";
import { PageVersionsService } from "../page-versions.service";
import { SpaceAccessService } from "../space-access.service";
import { spaceDocumentName } from "../space-collab.provider";
import { SpacesService } from "../spaces.service";
import { assertDocumentPage } from "../whiteboard-pages";
import { AgentContentService, revisionOf } from "./agent-content.service";

/** One way to change a text; what it does not touch stays as it is. */
export interface TextEdit {
  append?: string;
  replace_section?: { heading: string[]; markdown: string };
  edits?: { find: string; replace: string }[];
}

const STREAK_MS = 60 * 60_000;
/** Of the document as JSON, well under the 10 MB collab can save. */
const MAX_DOC_CHARS = 5_000_000;

/** Runs a Markdown conversion; what it refuses is the caller's to fix. */
export function fromMarkdown<T>(convert: () => T): T {
  try {
    return convert();
  } catch (error) {
    if (
      error instanceof MarkdownEditError ||
      error instanceof MarkdownImportError
    )
      throw new BadRequestException(error.message);
    throw error;
  }
}

const kindsOf = (edit: TextEdit) =>
  Object.entries(edit)
    .filter(([, value]) => value !== undefined)
    .map(([kind]) => kind);

function applyEdit(
  content: unknown,
  shown: unknown,
  edit: TextEdit,
): MarkdownEdit | null {
  const { append, replace_section: section, edits } = edit;
  if (kindsOf(edit).length > 1)
    throw new BadRequestException(
      "Send only one of append, replace_section and edits per call",
    );
  return fromMarkdown(() => {
    if (append !== undefined) return appendMarkdown(content, append);
    if (section)
      return replaceSection(content, section.heading, section.markdown);
    if (edits) return editMarkdown(content, edits, shown);
    return null;
  });
}

/** Changes texts for agents through the live document, so people who have it open see it and lose nothing. */
@Injectable()
export class AgentEditService {
  /**
   * The last thing each connection left written on a page: while it is still there, its edits are one streak.
   * shortcut: in memory, so a restart or a second API instance only means one more copy; move to a table if copies pile up.
   */
  private readonly streaks = new Map<
    string,
    { connectionId?: string; revision: string; at: number }
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SpaceAccessService,
    private readonly content: AgentContentService,
    private readonly versions: PageVersionsService,
    private readonly spaces: SpacesService,
    private readonly collab: CollabClient,
  ) {}

  async page(
    user: AuthenticatedUser,
    id: string,
    revision: string,
    { title, ...edit }: TextEdit & { title?: string },
  ) {
    assertDocumentPage(await this.access.requireEditablePage(user, id));
    const {
      page,
      shown,
      revision: current,
    } = await this.content.page(user, id);
    if (current !== revision) throw contentChanged();
    const change = applyEdit(page.content, shown, edit);
    if (!change && title === undefined) throw nothingToChange("title");
    const before = page.content ?? EMPTY_DOC;
    const body = change?.doc ?? before;
    this.assertBody(body, user.orgId);

    if (!this.inStreak(user, id, current))
      await this.versions.keepCopy(user, page);
    const written = await this.collab.replace(pageDocumentName(id), body, {
      userId: user.id,
      title,
      expected: { body: before, title: page.title },
    });
    const next = revisionOf(written.title, written.body);
    this.noteStreak(user, id, next);

    await audit(this.prisma, {
      action: "Page.UPDATE",
      actorId: user.id,
      organizationId: user.orgId,
      entityType: "Page",
      entityId: id,
      oldValues: { title: page.title },
      newValues: { title: written.title, edit: kindsOf(edit) },
    });
    return {
      page: { ...page, title: written.title },
      revision: next,
      dropped: change?.dropped ?? [],
    };
  }

  /** Spaces have no versions: the description that was there stays in the audit log. */
  async space(
    user: AuthenticatedUser,
    id: string,
    revision: string,
    { name, ...edit }: TextEdit & { name?: string },
  ) {
    await this.access.requireSpace(user, id, "MANAGE");
    const {
      space,
      shown,
      revision: current,
    } = await this.content.space(user, id);
    if (current !== revision) throw contentChanged();
    const change = applyEdit(space.descriptionContent, shown, edit);
    if (!change && name === undefined) throw nothingToChange("name");

    let body: unknown = space.descriptionContent;
    if (change) {
      this.assertBody(change.doc, user.orgId);
      ({ body } = await this.collab.replace(spaceDocumentName(id), change.doc, {
        userId: user.id,
        expected: { body: space.descriptionContent ?? EMPTY_DOC },
      }));
      await audit(this.prisma, {
        action: "Space.UPDATE",
        actorId: user.id,
        organizationId: user.orgId,
        entityType: "Space",
        entityId: id,
        oldValues: { descriptionContent: space.descriptionContent },
        newValues: { edit: kindsOf(edit) },
      });
    }
    if (name !== undefined && name !== space.name)
      await this.spaces.update(user, id, { name });
    return {
      name: name ?? space.name,
      revision: revisionOf(name ?? space.name, body),
      dropped: change?.dropped ?? [],
    };
  }

  /** What a connection just wrote itself needs no copy before its next edit. */
  noteStreak(user: AuthenticatedUser, pageId: string, revision: string) {
    const now = Date.now();
    for (const [id, { at }] of this.streaks)
      if (now - at > STREAK_MS) this.streaks.delete(id);
    this.streaks.set(pageId, {
      connectionId: user.agent?.connectionId,
      revision,
      at: now,
    });
  }

  private inStreak(user: AuthenticatedUser, pageId: string, revision: string) {
    const last = this.streaks.get(pageId);
    return (
      last !== undefined &&
      last.connectionId === user.agent?.connectionId &&
      last.revision === revision &&
      Date.now() - last.at <= STREAK_MS
    );
  }

  private assertBody(body: unknown, orgId: string) {
    assertPageContent(body, orgId);
    if (JSON.stringify(body).length > MAX_DOC_CHARS)
      throw new BadRequestException(
        "This text is too long: split it into several pages",
      );
  }
}

const nothingToChange = (field: string) =>
  new BadRequestException(
    `Nothing to change: send ${field}, append, replace_section or edits`,
  );
