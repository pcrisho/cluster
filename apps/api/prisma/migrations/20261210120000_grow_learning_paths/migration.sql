-- AlterTable
ALTER TABLE "course_assignments" ADD COLUMN     "pathId" TEXT,
ALTER COLUMN "courseId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "learning_paths" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "CourseStatus" NOT NULL DEFAULT 'DRAFT',
    "restricted" BOOLEAN NOT NULL DEFAULT false,
    "sequential" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "learning_paths_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "learning_path_courses" (
    "pathId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT app_org_id(),
    "courseId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "learning_path_courses_pkey" PRIMARY KEY ("pathId","courseId")
);

-- CreateTable
CREATE TABLE "course_prerequisites" (
    "courseId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT app_org_id(),
    "prerequisiteId" TEXT NOT NULL,

    CONSTRAINT "course_prerequisites_pkey" PRIMARY KEY ("courseId","prerequisiteId")
);

-- CreateIndex
CREATE INDEX "learning_paths_organizationId_status_idx" ON "learning_paths"("organizationId", "status");

-- CreateIndex
CREATE INDEX "learning_path_courses_courseId_idx" ON "learning_path_courses"("courseId");

-- CreateIndex
CREATE INDEX "course_prerequisites_prerequisiteId_idx" ON "course_prerequisites"("prerequisiteId");

-- CreateIndex
CREATE UNIQUE INDEX "course_assignments_pathId_userId_key" ON "course_assignments"("pathId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "course_assignments_pathId_orgNodeId_key" ON "course_assignments"("pathId", "orgNodeId");

-- CreateIndex
CREATE UNIQUE INDEX "course_assignments_pathId_positionId_key" ON "course_assignments"("pathId", "positionId");

-- AddForeignKey
ALTER TABLE "course_assignments" ADD CONSTRAINT "course_assignments_pathId_fkey" FOREIGN KEY ("pathId") REFERENCES "learning_paths"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_paths" ADD CONSTRAINT "learning_paths_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_path_courses" ADD CONSTRAINT "learning_path_courses_pathId_fkey" FOREIGN KEY ("pathId") REFERENCES "learning_paths"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_path_courses" ADD CONSTRAINT "learning_path_courses_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_prerequisites" ADD CONSTRAINT "course_prerequisites_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_prerequisites" ADD CONSTRAINT "course_prerequisites_prerequisiteId_fkey" FOREIGN KEY ("prerequisiteId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- An assignment targets exactly one of a course and a learning path.
ALTER TABLE "course_assignments" ADD CONSTRAINT "course_assignments_one_target"
  CHECK (("courseId" IS NULL) <> ("pathId" IS NULL));

-- Organization from the parent: an assignment from its course or path; path courses and prerequisites
-- from the path / course, and their second course must belong to the same organization.
DROP TRIGGER org_from_parent ON "course_assignments";
CREATE TRIGGER org_from_parent BEFORE INSERT OR UPDATE OF "courseId", "pathId", "organizationId" ON "course_assignments"
  FOR EACH ROW EXECUTE FUNCTION org_from_parent('courses', 'courseId', 'learning_paths', 'pathId');
CREATE TRIGGER org_from_parent BEFORE INSERT OR UPDATE OF "pathId", "organizationId" ON "learning_path_courses"
  FOR EACH ROW EXECUTE FUNCTION org_from_parent('learning_paths', 'pathId');
CREATE TRIGGER org_from_course BEFORE INSERT OR UPDATE OF "courseId", "organizationId" ON "learning_path_courses"
  FOR EACH ROW EXECUTE FUNCTION org_from_parent('courses', 'courseId');
CREATE TRIGGER org_from_parent BEFORE INSERT OR UPDATE OF "courseId", "organizationId" ON "course_prerequisites"
  FOR EACH ROW EXECUTE FUNCTION org_from_parent('courses', 'courseId');
CREATE TRIGGER org_from_prerequisite BEFORE INSERT OR UPDATE OF "prerequisiteId", "organizationId" ON "course_prerequisites"
  FOR EACH ROW EXECUTE FUNCTION org_from_parent('courses', 'prerequisiteId');

ALTER TABLE "learning_paths" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON "learning_paths"
  USING ("organizationId" = (SELECT app_org_id()))
  WITH CHECK ("organizationId" = (SELECT app_org_id()));

ALTER TABLE "learning_path_courses" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON "learning_path_courses"
  USING ("organizationId" = (SELECT app_org_id()))
  WITH CHECK ("organizationId" = (SELECT app_org_id()));

ALTER TABLE "course_prerequisites" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON "course_prerequisites"
  USING ("organizationId" = (SELECT app_org_id()))
  WITH CHECK ("organizationId" = (SELECT app_org_id()));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cluster_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "learning_paths", "learning_path_courses", "course_prerequisites" TO cluster_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cluster_system') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "learning_paths", "learning_path_courses", "course_prerequisites" TO cluster_system;
  END IF;
END $$;
