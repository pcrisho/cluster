-- AlterTable
ALTER TABLE "pages" ADD COLUMN     "restricted" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "page_access" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT app_org_id(),
    "pageId" TEXT NOT NULL,
    "role" "AccessRole" NOT NULL,
    "userId" TEXT,
    "orgNodeId" TEXT,
    "positionId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "page_access_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "page_access_pageId_idx" ON "page_access"("pageId");

-- CreateIndex
CREATE INDEX "page_access_userId_idx" ON "page_access"("userId");

-- CreateIndex
CREATE INDEX "page_access_orgNodeId_idx" ON "page_access"("orgNodeId");

-- CreateIndex
CREATE INDEX "page_access_positionId_idx" ON "page_access"("positionId");

-- CreateIndex
CREATE UNIQUE INDEX "page_access_pageId_userId_key" ON "page_access"("pageId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "page_access_pageId_orgNodeId_key" ON "page_access"("pageId", "orgNodeId");

-- CreateIndex
CREATE UNIQUE INDEX "page_access_pageId_positionId_key" ON "page_access"("pageId", "positionId");

-- CreateIndex
CREATE INDEX "pages_spaceId_restricted_idx" ON "pages"("spaceId", "restricted");

-- AddForeignKey
ALTER TABLE "page_access" ADD CONSTRAINT "page_access_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page_access" ADD CONSTRAINT "page_access_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page_access" ADD CONSTRAINT "page_access_orgNodeId_fkey" FOREIGN KEY ("orgNodeId") REFERENCES "org_nodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page_access" ADD CONSTRAINT "page_access_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "positions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Principal & role integrity
ALTER TABLE "page_access" ADD CONSTRAINT "page_access_one_principal" CHECK (num_nonnulls("userId", "orgNodeId", "positionId") = 1);
ALTER TABLE "page_access" ADD CONSTRAINT "page_access_role_allowed" CHECK ("role" IN ('VIEWER', 'EDITOR'));

-- RLS & org propagation from parent Page
CREATE TRIGGER org_from_parent
  BEFORE INSERT OR UPDATE OF "pageId", "organizationId" ON "page_access"
  FOR EACH ROW EXECUTE FUNCTION org_from_parent('pages', 'pageId');

ALTER TABLE "page_access" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON "page_access"
  USING ("organizationId" = (SELECT app_org_id()))
  WITH CHECK ("organizationId" = (SELECT app_org_id()));
