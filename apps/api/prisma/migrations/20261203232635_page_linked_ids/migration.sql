-- AlterTable
ALTER TABLE "pages" ADD COLUMN     "linkedPageIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateIndex
CREATE INDEX "pages_linkedPageIds_idx" ON "pages" USING GIN ("linkedPageIds");
