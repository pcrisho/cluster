import { Injectable } from "@nestjs/common";
import { AccessRole, PageKind } from "@prisma/client";
import { collectPageMentionIds, docToMarkdown } from "@cluster/editor-schema";
import { createHash } from "crypto";
import { bestEffort } from "../../../common/best-effort";
import type { AuthenticatedUser } from "../../../common/decorators";
import { PrismaService } from "../../../prisma/prisma.service";
import { webUrl } from "../../agents/agent-urls";
import { CollabClient } from "../../collab/collab.client";
import { pageDocumentName } from "../page-collab.provider";
import { SearchService } from "../search.service";
import { SpaceAccessService } from "../space-access.service";
import { spaceDocumentName } from "../space-collab.provider";

/** Names one state of a text, so an edit can say which one it was written against. Postgres reorders the keys of JSON, so they are sorted. */
export const revisionOf = (title: string, content: unknown) =>
  createHash("sha256")
    .update(
      JSON.stringify([title, content ?? null], (_key, value: unknown) =>
        value && typeof value === "object" && !Array.isArray(value)
          ? Object.fromEntries(
              Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)),
            )
          : value,
      ),
    )
    .digest("hex")
    .slice(0, 16);

export const spaceUrl = (id: string) => `${webUrl()}/know/spaces/${id}`;
export const pageUrl = (page: { id: string; spaceId: string }) =>
  `${spaceUrl(page.spaceId)}/${page.id}`;

/** Pages and space descriptions as agents read them: the live text, in Markdown. */
@Injectable()
export class AgentContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SpaceAccessService,
    private readonly collab: CollabClient,
    private readonly search: SearchService,
  ) {}

  async page(user: AuthenticatedUser, id: string) {
    const { role } = await this.access.requirePage(user, id, "READ");
    const { ydocRevision } = await this.prisma.page.findUniqueOrThrow({
      where: { id },
      select: { ydocRevision: true },
    });
    // What people are typing reaches the row a few seconds late; read on if collab is down.
    if (ydocRevision > 0)
      await bestEffort("collab flush", () =>
        this.collab.flush(pageDocumentName(id)),
      );
    const page = await this.prisma.page.findUniqueOrThrow({
      where: { id },
      include: { space: { select: { name: true } } },
    });
    const board = page.kind === PageKind.WHITEBOARD;
    return {
      page,
      canEdit: role !== AccessRole.VIEWER && !board,
      revision: revisionOf(page.title, page.content),
      ...(board
        ? {
            shown: null,
            markdown: page.searchText ?? "",
            lost: ["the drawing itself"],
          }
        : await this.toMarkdown(user, page.content)),
    };
  }

  async space(user: AuthenticatedUser, id: string) {
    const role = await this.access.requireSpace(user, id, "READ");
    const { ydocRevision } = await this.prisma.space.findUniqueOrThrow({
      where: { id },
      select: { ydocRevision: true },
    });
    if (ydocRevision > 0)
      await bestEffort("collab flush", () =>
        this.collab.flush(spaceDocumentName(id)),
      );
    const space = await this.prisma.space.findUniqueOrThrow({ where: { id } });
    return {
      space,
      role,
      revision: revisionOf(space.name, space.descriptionContent),
      ...(await this.toMarkdown(user, space.descriptionContent)),
    };
  }

  /**
   * A mention keeps the title it had when it was written: shown only for pages this user can read.
   * `shown` is the document the Markdown was made from.
   */
  private async toMarkdown(user: AuthenticatedUser, content: unknown) {
    const mentioned = [...collectPageMentionIds(content)];
    if (mentioned.length === 0)
      return { shown: content, ...docToMarkdown(content) };
    const readable = new Map(
      (await this.search.resolvePages(user, mentioned)).map((p) => [
        p.id,
        p.title,
      ]),
    );
    const shown: unknown = JSON.parse(JSON.stringify(content), (_key, node) =>
      node?.type === "pageMention"
        ? {
            ...node,
            attrs: {
              ...node.attrs,
              label: readable.get(node.attrs?.id) ?? "(page without access)",
            },
          }
        : node,
    );
    return { shown, ...docToMarkdown(shown) };
  }
}
