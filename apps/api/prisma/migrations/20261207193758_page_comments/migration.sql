-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "knowCommentsEnabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "instance_settings" ADD COLUMN     "knowCommentsAllowed" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "pages" ADD COLUMN     "commentsEnabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "spaces" ADD COLUMN     "commentsEnabled" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "page_comments" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT app_org_id(),
    "pageId" TEXT NOT NULL,
    "parentId" TEXT,
    "authorId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "mentionedUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "anchorQuote" TEXT,
    "anchorPrefix" TEXT,
    "anchorSuffix" TEXT,
    "anchorRelStart" TEXT,
    "anchorRelEnd" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "editedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "page_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "page_comment_reactions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT app_org_id(),
    "commentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "emoji" VARCHAR(16) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "page_comment_reactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "page_comments_pageId_parentId_createdAt_idx" ON "page_comments"("pageId", "parentId", "createdAt");

-- CreateIndex
CREATE INDEX "page_comments_parentId_createdAt_idx" ON "page_comments"("parentId", "createdAt");

-- CreateIndex
CREATE INDEX "page_comments_authorId_idx" ON "page_comments"("authorId");

-- CreateIndex
CREATE INDEX "page_comment_reactions_commentId_idx" ON "page_comment_reactions"("commentId");

-- CreateIndex
CREATE UNIQUE INDEX "page_comment_reactions_commentId_userId_emoji_key" ON "page_comment_reactions"("commentId", "userId", "emoji");

-- AddForeignKey
ALTER TABLE "page_comments" ADD CONSTRAINT "page_comments_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page_comments" ADD CONSTRAINT "page_comments_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "page_comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page_comments" ADD CONSTRAINT "page_comments_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page_comments" ADD CONSTRAINT "page_comments_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page_comment_reactions" ADD CONSTRAINT "page_comment_reactions_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "page_comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page_comment_reactions" ADD CONSTRAINT "page_comment_reactions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Reply integrity: replies cannot carry anchors or thread resolution fields
ALTER TABLE "page_comments" ADD CONSTRAINT "page_comments_reply_no_anchor" CHECK (
  "parentId" IS NULL OR (
    "anchorQuote" IS NULL AND
    "anchorPrefix" IS NULL AND
    "anchorSuffix" IS NULL AND
    "anchorRelStart" IS NULL AND
    "anchorRelEnd" IS NULL AND
    "resolvedAt" IS NULL AND
    "resolvedById" IS NULL
  )
);

-- RLS & org propagation from parent rows
CREATE TRIGGER org_from_parent
  BEFORE INSERT OR UPDATE OF "pageId", "organizationId" ON "page_comments"
  FOR EACH ROW EXECUTE FUNCTION org_from_parent('pages', 'pageId');

CREATE TRIGGER org_from_parent
  BEFORE INSERT OR UPDATE OF "commentId", "organizationId" ON "page_comment_reactions"
  FOR EACH ROW EXECUTE FUNCTION org_from_parent('page_comments', 'commentId');

ALTER TABLE "page_comments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON "page_comments"
  USING ("organizationId" = (SELECT app_org_id()))
  WITH CHECK ("organizationId" = (SELECT app_org_id()));

ALTER TABLE "page_comment_reactions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON "page_comment_reactions"
  USING ("organizationId" = (SELECT app_org_id()))
  WITH CHECK ("organizationId" = (SELECT app_org_id()));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cluster_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "page_comments" TO cluster_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "page_comment_reactions" TO cluster_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cluster_system') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "page_comments" TO cluster_system;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "page_comment_reactions" TO cluster_system;
  END IF;
END $$;
