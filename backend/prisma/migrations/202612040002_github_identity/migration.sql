ALTER TABLE "User" ALTER COLUMN "email" DROP NOT NULL,
  ADD COLUMN "githubId" TEXT,
  ADD COLUMN "username" TEXT,
  ADD COLUMN "avatarUrl" TEXT,
  ADD COLUMN "profileUrl" TEXT,
  ADD COLUMN "bio" TEXT;

CREATE UNIQUE INDEX "User_githubId_key" ON "User"("githubId");
