import { BadRequestException } from "@nestjs/common";
import { PageKind, type PrismaClient } from "@prisma/client";
import { collectWhiteboardIds, extractText } from "@cluster/editor-schema";
import { orgKeyPrefix } from "../storage/file-url";

/** Board objects: organizations/<org>/whiteboards/<id>/ (no pageId, so moving a page moves nothing). */
export const whiteboardFolder = (orgId: string, id: string) =>
  `${orgKeyPrefix(orgId)}whiteboards/${id}/`;

export const whiteboardDocumentName = (id: string) => `know.whiteboard:${id}`;

const notDocument = () =>
  new BadRequestException({
    code: "PAGE_NOT_DOCUMENT",
    message: "This page is a whiteboard, not a document",
  });

/** Markdown, versions and embedded boards exist only on DOCUMENT pages. */
export function assertDocumentPage(page: { kind: PageKind }): void {
  if (page.kind !== PageKind.DOCUMENT) throw notDocument();
}

type Db = Pick<PrismaClient, "whiteboard">;

/**
 * The embedded boards a body references must belong to that page (`pageId` null: a page not
 * created yet owns none). Returns false when one does not; callers pick the status.
 */
export async function ownsWhiteboards(
  db: Db,
  pageId: string | null,
  body: unknown,
): Promise<boolean> {
  const ids = [...collectWhiteboardIds(body)];
  if (ids.length === 0) return true;
  if (!pageId) return false;
  const owned = await db.whiteboard.count({
    where: { id: { in: ids }, pageId, isStandalone: false },
  });
  return owned === ids.length;
}

export const foreignWhiteboard = () =>
  new BadRequestException({
    code: "WHITEBOARD_NOT_IN_PAGE",
    message: "A whiteboard in this page belongs to another page",
  });

/**
 * What search matches for a page: its body text plus the text written on the boards it shows
 * (embedded boards still in the body, and the board of a WHITEBOARD page).
 */
export async function pageSearchText(
  db: Db,
  pageId: string,
  body: unknown,
): Promise<string> {
  const ids = [...collectWhiteboardIds(body)];
  const boards = await db.whiteboard.findMany({
    where: { pageId, OR: [{ isStandalone: true }, { id: { in: ids } }] },
    select: { searchText: true },
    orderBy: { createdAt: "asc" },
  });
  return [extractText(body), ...boards.map((b) => b.searchText)]
    .filter(Boolean)
    .join(" ");
}
