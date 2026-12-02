-- AlterTable
ALTER TABLE "markups" ADD COLUMN     "issue_id" UUID;

-- CreateIndex
CREATE INDEX "markups_issue_id_idx" ON "markups"("issue_id");

-- AddForeignKey
ALTER TABLE "markups" ADD CONSTRAINT "markups_issue_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "records"("id") ON DELETE SET NULL ON UPDATE CASCADE;
