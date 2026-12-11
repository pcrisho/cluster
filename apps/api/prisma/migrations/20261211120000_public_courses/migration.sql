-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "externalSignupPaused" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "publicCoursesEnabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "externalEmail" TEXT,
ADD COLUMN     "learnerAccountId" TEXT;

-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "public" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "instance_settings" ADD COLUMN     "externalCapPerOrg" INTEGER NOT NULL DEFAULT 1000,
ADD COLUMN     "learnerSignupOpen" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "publicCoursesAllowed" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "learner_accounts" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT,
    "passwordSetAt" TIMESTAMP(3),
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "locale" TEXT,
    "blockedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "learner_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "learner_accounts_email_key" ON "learner_accounts"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_learnerAccountId_organizationId_key" ON "User"("learnerAccountId", "organizationId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_learnerAccountId_fkey" FOREIGN KEY ("learnerAccountId") REFERENCES "learner_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Learner accounts are instance-level authentication state, not tenant data: the app role gets
-- nothing on them (default privileges grant it DML); only the system client touches them.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cluster_app') THEN
    REVOKE ALL ON "learner_accounts" FROM cluster_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cluster_system') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "learner_accounts" TO cluster_system;
  END IF;
END $$;
