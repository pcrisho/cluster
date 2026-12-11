import type { PrismaClient } from "@prisma/client";
import { StorageService } from "../storage/storage.service";

const IMAGE_KEY =
  /^organizations\/[^/]+\/(pages|spaces)\/[^/]+\/images\/[^/]+$/;
const DOCUMENT_KEY = /^organizations\/[^/]+\/documents\/[^/]+\/[^/]+$/;
const WHITEBOARD_KEY = /^organizations\/[^/]+\/whiteboards\/([^/]+)\//;
const ORG_PREFIX = /^organizations\/([^/]+)\//;
/** An upload is stored a moment before the editor saves it into the body. */
const DEFAULT_GRACE_MS = 60 * 60 * 1000;

interface StoredObject {
  name: string;
  lastModified: Date;
}

/**
 * The decision, apart from the database and the bucket: an image or document nothing references,
 * or an object of a board that has no row, once older than `cutoff`; and every object of a board
 * this sweep removes (`deadBoards`), however recent.
 */
export function orphanKeys(input: {
  objects: StoredObject[];
  referenced: ReadonlySet<string>;
  liveBoards: ReadonlySet<string>;
  deadBoards: ReadonlySet<string>;
  cutoff: number;
}): string[] {
  const { objects, referenced, liveBoards, deadBoards, cutoff } = input;
  return objects
    .filter((o) => {
      const board = WHITEBOARD_KEY.exec(o.name)?.[1];
      if (board !== undefined) {
        if (deadBoards.has(board)) return true;
        return !liveBoards.has(board) && o.lastModified.getTime() < cutoff;
      }
      return (
        (IMAGE_KEY.test(o.name) || DOCUMENT_KEY.test(o.name)) &&
        !referenced.has(o.name) &&
        o.lastModified.getTime() < cutoff
      );
    })
    .map((o) => o.name);
}

/**
 * Page and space images that no page body, saved version or space description references,
 * document files no version row knows (a failed write after the upload, a failed cleanup), and
 * whiteboard objects: those of boards that no longer exist, and embedded boards no page body or
 * saved version shows any more (their block was removed; the grace counts from the page's last
 * edit, so undoing a removal still finds the board). `apply` deletes them. `prefix` narrows the
 * sweep (the e2e shares its bucket with dev, whose pages its database does not know).
 */
export async function sweepOrphanImages(
  prisma: Pick<PrismaClient, "$queryRaw" | "$executeRaw">,
  storage: StorageService,
  options: { apply: boolean; graceMs?: number; prefix?: string },
): Promise<string[]> {
  const cutoff = Date.now() - (options.graceMs ?? DEFAULT_GRACE_MS);
  const before = new Date(cutoff);
  const orgId = options.prefix
    ? ORG_PREFIX.exec(options.prefix)?.[1]
    : undefined;

  const referenced = new Set(
    (
      await prisma.$queryRaw<{ key: string }[]>`
        SELECT unnest(regexp_matches("content"::text, '"(organizations/[^"]+)"', 'g')) AS "key" FROM "pages"
        UNION
        SELECT unnest(regexp_matches("content"::text, '"(organizations/[^"]+)"', 'g')) AS "key" FROM "page_versions"
        UNION
        SELECT unnest(regexp_matches("descriptionContent"::text, '"(organizations/[^"]+)"', 'g')) AS "key" FROM "spaces"
        UNION
        SELECT "key" FROM "document_versions"`
    ).map((row) => row.key),
  );
  const deadBoards = new Set(
    (
      await prisma.$queryRaw<{ id: string }[]>`
        SELECT w."id" FROM "whiteboards" w JOIN "pages" p ON p."id" = w."pageId"
        WHERE NOT w."isStandalone"
          AND w."createdAt" < ${before} AND p."updatedAt" < ${before}
          AND (${orgId ?? null}::text IS NULL OR w."organizationId" = ${orgId ?? null}::text)
          AND strpos(p."content"::text, w."id") = 0
          AND NOT EXISTS (
            SELECT 1 FROM "page_versions" v
            WHERE v."pageId" = w."pageId" AND strpos(v."content"::text, w."id") > 0)`
    ).map((row) => row.id),
  );
  const liveBoards = new Set(
    (
      await prisma.$queryRaw<{ id: string }[]>`SELECT "id" FROM "whiteboards"`
    ).map((row) => row.id),
  );

  const orphans = orphanKeys({
    objects: await storage.listObjects(options.prefix ?? "organizations/"),
    referenced,
    liveBoards,
    deadBoards,
    cutoff,
  });

  if (options.apply) {
    if (deadBoards.size > 0)
      await prisma.$executeRaw`DELETE FROM "whiteboards" WHERE "id" = ANY(${[...deadBoards]}::text[])`;
    for (const key of orphans) await storage.deleteFile(key);
  }
  return orphans;
}
