-- AlterTable
ALTER TABLE "UploadDocument" ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "dismissedAt" TIMESTAMP(3),
ADD COLUMN     "failure" TEXT,
ADD COLUMN     "size" INTEGER,
ADD COLUMN     "stagingKey" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Existing rows all came from signed uploads, which staged their PDF under the intent ID.
UPDATE "UploadDocument" SET "stagingKey" = 'staging/' || "id";

-- CreateIndex
CREATE UNIQUE INDEX "UploadDocument_stagingKey_key" ON "UploadDocument"("stagingKey");

-- CreateIndex
CREATE INDEX "UploadDocument_status_expiresAt_idx" ON "UploadDocument"("status", "expiresAt");
