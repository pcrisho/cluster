-- docs/specs/mcp/know-agents R-01, R-05: a version is a label a person writes; what Cluster keeps on its own has none.
ALTER TABLE "page_versions" ADD COLUMN "label" TEXT;

-- Existing versions keep the name people know them by.
UPDATE "page_versions" SET "label" = 'v' || "version";

CREATE UNIQUE INDEX "page_versions_pageId_label_key" ON "page_versions"("pageId", "label");
