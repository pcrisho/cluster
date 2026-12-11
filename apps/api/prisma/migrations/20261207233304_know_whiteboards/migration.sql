-- CreateEnum
CREATE TYPE "PageKind" AS ENUM ('DOCUMENT', 'WHITEBOARD');

-- AlterTable
ALTER TABLE "pages" ADD COLUMN     "kind" "PageKind" NOT NULL DEFAULT 'DOCUMENT';

-- CreateTable
CREATE TABLE "whiteboards" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT app_org_id(),
    "pageId" TEXT NOT NULL,
    "isStandalone" BOOLEAN NOT NULL DEFAULT false,
    "title" TEXT NOT NULL DEFAULT '',
    "scene" JSONB NOT NULL DEFAULT '{"schemaVersion":1,"elements":[],"files":{}}',
    "searchText" TEXT NOT NULL DEFAULT '',
    "previewLightKey" TEXT,
    "previewDarkKey" TEXT,
    "previewRevision" INTEGER NOT NULL DEFAULT 0,
    "ydoc" BYTEA,
    "ydocRevision" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT NOT NULL,
    "lastEditedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whiteboards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whiteboard_assets" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT app_org_id(),
    "whiteboardId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "mimetype" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whiteboard_assets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "whiteboards_pageId_idx" ON "whiteboards"("pageId");

-- CreateIndex
CREATE UNIQUE INDEX "whiteboard_assets_whiteboardId_fileId_key" ON "whiteboard_assets"("whiteboardId", "fileId");

-- AddForeignKey
ALTER TABLE "whiteboards" ADD CONSTRAINT "whiteboards_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whiteboards" ADD CONSTRAINT "whiteboards_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whiteboards" ADD CONSTRAINT "whiteboards_lastEditedById_fkey" FOREIGN KEY ("lastEditedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whiteboard_assets" ADD CONSTRAINT "whiteboard_assets_whiteboardId_fkey" FOREIGN KEY ("whiteboardId") REFERENCES "whiteboards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whiteboard_assets" ADD CONSTRAINT "whiteboard_assets_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One standalone whiteboard per page (the content of a WHITEBOARD page).
CREATE UNIQUE INDEX "whiteboards_one_standalone_per_page" ON "whiteboards"("pageId") WHERE "isStandalone" = true;

-- RLS & org propagation from parent rows
CREATE TRIGGER org_from_parent
  BEFORE INSERT OR UPDATE OF "pageId", "organizationId" ON "whiteboards"
  FOR EACH ROW EXECUTE FUNCTION org_from_parent('pages', 'pageId');

CREATE TRIGGER org_from_parent
  BEFORE INSERT OR UPDATE OF "whiteboardId", "organizationId" ON "whiteboard_assets"
  FOR EACH ROW EXECUTE FUNCTION org_from_parent('whiteboards', 'whiteboardId');

ALTER TABLE "whiteboards" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON "whiteboards"
  USING ("organizationId" = (SELECT app_org_id()))
  WITH CHECK ("organizationId" = (SELECT app_org_id()));

ALTER TABLE "whiteboard_assets" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON "whiteboard_assets"
  USING ("organizationId" = (SELECT app_org_id()))
  WITH CHECK ("organizationId" = (SELECT app_org_id()));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cluster_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "whiteboards" TO cluster_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "whiteboard_assets" TO cluster_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cluster_system') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "whiteboards" TO cluster_system;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "whiteboard_assets" TO cluster_system;
  END IF;
END $$;
