-- AlterTable
ALTER TABLE "derivatives" ADD COLUMN     "meta" JSONB;

-- AlterTable
ALTER TABLE "issues" ADD COLUMN     "bcf_guid" UUID;

-- AlterTable
ALTER TABLE "record_comments" ADD COLUMN     "bcf_guid" UUID;

-- CreateIndex
CREATE INDEX "issues_bcf_guid_idx" ON "issues"("bcf_guid");

-- CreateIndex
CREATE UNIQUE INDEX "record_comments_record_id_bcf_guid_key" ON "record_comments"("record_id", "bcf_guid");
