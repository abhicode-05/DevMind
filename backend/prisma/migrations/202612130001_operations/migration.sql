ALTER TYPE "JobStatus" ADD VALUE IF NOT EXISTS 'CANCELLED';
ALTER TABLE "Repository" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "IndexingJob"
  ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'index',
  ADD COLUMN "progress" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "activeKey" TEXT;
CREATE UNIQUE INDEX "IndexingJob_activeKey_key" ON "IndexingJob"("activeKey");
CREATE INDEX "RepositoryFile_repositoryId_createdAt_id_idx" ON "RepositoryFile"("repositoryId","createdAt","id");
CREATE INDEX "ToolReport_repositoryId_tool_createdAt_id_idx" ON "ToolReport"("repositoryId","tool","createdAt","id");
CREATE FUNCTION bump_repository_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.revision := OLD.revision + 1;
  RETURN NEW;
END $$;
CREATE TRIGGER repository_revision BEFORE UPDATE ON "Repository"
FOR EACH ROW EXECUTE FUNCTION bump_repository_revision();
CREATE FUNCTION touch_repository_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "Repository" SET "updatedAt" = clock_timestamp()
    WHERE id = COALESCE(NEW."repositoryId", OLD."repositoryId");
  RETURN NULL;
END $$;
CREATE TRIGGER source_revision AFTER INSERT OR UPDATE OR DELETE ON "RepositoryFile"
FOR EACH ROW EXECUTE FUNCTION touch_repository_source();
