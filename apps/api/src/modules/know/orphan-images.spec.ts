import { orphanKeys, sweepOrphanImages } from "./orphan-images";
import type { StorageService } from "../storage/storage.service";

const NOW = Date.parse("2026-12-07T12:00:00Z");
const OLD = new Date(NOW - 2 * 60 * 60 * 1000);
const NEW = new Date(NOW - 5 * 60 * 1000);
const CUTOFF = NOW - 60 * 60 * 1000;
const org = "organizations/o1";
const obj = (name: string, lastModified = OLD) => ({ name, lastModified });

describe("orphanKeys", () => {
  it("keeps referenced images and documents, drops old unreferenced ones", () => {
    const out = orphanKeys({
      objects: [
        obj(`${org}/pages/p/images/used.png`),
        obj(`${org}/pages/p/images/gone.png`),
        obj(`${org}/pages/p/images/fresh.png`, NEW),
        obj(`${org}/documents/d/v1.pdf`),
        obj(`${org}/uploads/avatar.png`),
      ],
      referenced: new Set([`${org}/pages/p/images/used.png`]),
      liveBoards: new Set(),
      deadBoards: new Set(),
      cutoff: CUTOFF,
    });
    expect(out).toEqual([
      `${org}/pages/p/images/gone.png`,
      `${org}/documents/d/v1.pdf`,
    ]);
  });

  it("keeps the objects of live boards and drops those of boards without a row", () => {
    const out = orphanKeys({
      objects: [
        obj(`${org}/whiteboards/live/assets/f.png`),
        obj(`${org}/whiteboards/live/preview-light.svg`),
        obj(`${org}/whiteboards/gone/assets/f.png`),
        obj(`${org}/whiteboards/gone/preview-dark.svg`, NEW),
      ],
      referenced: new Set(),
      liveBoards: new Set(["live"]),
      deadBoards: new Set(),
      cutoff: CUTOFF,
    });
    expect(out).toEqual([`${org}/whiteboards/gone/assets/f.png`]);
  });

  it("drops every object of a board the sweep removes, however recent", () => {
    const out = orphanKeys({
      objects: [obj(`${org}/whiteboards/dead/assets/f.png`, NEW)],
      referenced: new Set(),
      liveBoards: new Set(["dead"]),
      deadBoards: new Set(["dead"]),
      cutoff: CUTOFF,
    });
    expect(out).toEqual([`${org}/whiteboards/dead/assets/f.png`]);
  });
});

describe("sweepOrphanImages with whiteboards", () => {
  const setup = () => {
    const queries: string[] = [];
    const prisma = {
      $queryRaw: jest.fn((strings: TemplateStringsArray) => {
        const sql = strings.join("?");
        queries.push(sql);
        if (sql.includes("isStandalone"))
          return Promise.resolve([{ id: "dead" }]);
        if (sql.includes('SELECT "id" FROM "whiteboards"'))
          return Promise.resolve([{ id: "live" }, { id: "dead" }]);
        return Promise.resolve([]);
      }),
      $executeRaw: jest.fn(() => Promise.resolve(1)),
    };
    const storage = {
      listObjects: jest.fn(() =>
        Promise.resolve([
          obj(`${org}/whiteboards/live/assets/a.png`),
          obj(`${org}/whiteboards/dead/assets/b.png`, NEW),
        ]),
      ),
      deleteFile: jest.fn(() => Promise.resolve()),
    };
    return { prisma, storage, queries };
  };

  it("lists without deleting on a dry run", async () => {
    const { prisma, storage } = setup();
    const out = await sweepOrphanImages(
      prisma as never,
      storage as unknown as StorageService,
      { apply: false },
    );
    expect(out).toEqual([`${org}/whiteboards/dead/assets/b.png`]);
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    expect(storage.deleteFile).not.toHaveBeenCalled();
  });

  it("deletes unreferenced embedded boards and their objects with --apply", async () => {
    const { prisma, storage } = setup();
    await sweepOrphanImages(
      prisma as never,
      storage as unknown as StorageService,
      { apply: true },
    );
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    expect(storage.deleteFile).toHaveBeenCalledWith(
      `${org}/whiteboards/dead/assets/b.png`,
    );
  });
});
