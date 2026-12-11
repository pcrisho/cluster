// Moves document versions stored before v0.3.0 (organizations/<org>/{pages,spaces}/<id>/documents/…)
// to their document's own folder, so moving a document and then deleting its old page keeps the file.
// Lists them by default; with --apply, copies each object, points the row at it and deletes the old one.
//   dev: pnpm --filter @cluster/api storage:move-document-keys [--apply]   server: docker compose exec api node dist/scripts/move-document-keys.js [--apply]
import { relocatedDocumentKey } from "../modules/documents/document.constants";
import { SystemPrismaService } from "../prisma/system-prisma.service";
import { StorageService } from "../modules/storage/storage.service";

async function main() {
  const apply = process.argv.includes("--apply");
  const prisma = new SystemPrismaService();
  const storage = new StorageService();
  let moved = 0;
  const failed: string[] = [];
  try {
    const rows = await prisma.documentVersion.findMany({
      select: {
        id: true,
        organizationId: true,
        documentId: true,
        version: true,
        key: true,
      },
    });
    for (const row of rows) {
      const to = relocatedDocumentKey(row);
      if (!to) continue;
      console.log(`${row.key} -> ${to}`);
      moved++;
      if (!apply) continue;
      // Copy first and delete last: a run cut short leaves the file readable, and rerunning finishes it.
      try {
        await storage.copyObject(row.key, to);
        await prisma.documentVersion.update({
          where: { id: row.id },
          data: { key: to },
        });
        await storage.deleteFile(row.key);
      } catch (error) {
        // A missing object must not stop the others: report it and go on.
        failed.push(row.key);
        console.error(`failed: ${row.key}: ${String(error)}`);
      }
    }
    console.log(
      `${moved - failed.length} document version(s) ${apply ? "moved" : "to move (dry run, pass --apply to move them)"}`,
    );
    if (failed.length > 0) {
      console.error(`${failed.length} could not be moved (listed above)`);
      process.exitCode = 1;
    }
  } finally {
    storage.onModuleDestroy();
    await prisma.$disconnect();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
