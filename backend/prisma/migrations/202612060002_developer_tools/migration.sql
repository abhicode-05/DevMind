CREATE TABLE "ToolReport" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "repositoryId" UUID NOT NULL REFERENCES "Repository"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "tool" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    PRIMARY KEY ("id")
);
CREATE INDEX "ToolReport_repositoryId_tool_createdAt_idx"
    ON "ToolReport"("repositoryId", "tool", "createdAt");
