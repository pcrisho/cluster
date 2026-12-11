-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "commentsEnabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "PostComment" ADD COLUMN     "editedAt" TIMESTAMP(3),
ADD COLUMN     "parentId" TEXT;

-- CreateTable
CREATE TABLE "PostCommentReaction" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT app_org_id(),
    "commentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "emoji" VARCHAR(16) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PostCommentReaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PostCommentReaction_commentId_idx" ON "PostCommentReaction"("commentId");

-- CreateIndex
CREATE UNIQUE INDEX "PostCommentReaction_commentId_userId_emoji_key" ON "PostCommentReaction"("commentId", "userId", "emoji");

-- CreateIndex
CREATE INDEX "PostComment_postId_parentId_createdAt_idx" ON "PostComment"("postId", "parentId", "createdAt");

-- CreateIndex
CREATE INDEX "PostComment_parentId_createdAt_idx" ON "PostComment"("parentId", "createdAt");

-- AddForeignKey
ALTER TABLE "PostComment" ADD CONSTRAINT "PostComment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "PostComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostCommentReaction" ADD CONSTRAINT "PostCommentReaction_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "PostComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostCommentReaction" ADD CONSTRAINT "PostCommentReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- RLS & org propagation from parent PostComment
CREATE TRIGGER org_from_parent
  BEFORE INSERT OR UPDATE OF "commentId", "organizationId" ON "PostCommentReaction"
  FOR EACH ROW EXECUTE FUNCTION org_from_parent('PostComment', 'commentId');

ALTER TABLE "PostCommentReaction" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON "PostCommentReaction"
  USING ("organizationId" = (SELECT app_org_id()))
  WITH CHECK ("organizationId" = (SELECT app_org_id()));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cluster_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "PostCommentReaction" TO cluster_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cluster_system') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "PostCommentReaction" TO cluster_system;
  END IF;
END $$;
