-- AlterTable
ALTER TABLE "instance_settings" ADD COLUMN     "knowCodeFilesAllowed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "knowScriptFilesAllowed" BOOLEAN NOT NULL DEFAULT false;
