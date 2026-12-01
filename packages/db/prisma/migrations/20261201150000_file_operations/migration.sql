-- DropIndex
DROP INDEX "versions_storage_key_key";

-- AlterTable
ALTER TABLE "documents" ADD COLUMN     "deleted_by_id" UUID,
ADD COLUMN     "locked_at" TIMESTAMP(3),
ADD COLUMN     "locked_by_id" UUID;

-- AlterTable
ALTER TABLE "folders" ADD COLUMN     "deleted_at" TIMESTAMP(3),
ADD COLUMN     "deleted_by_id" UUID;

-- AlterTable
ALTER TABLE "versions" ADD COLUMN     "restored_from_id" UUID;

-- AddForeignKey
ALTER TABLE "folders" ADD CONSTRAINT "folders_deleted_by_id_fkey" FOREIGN KEY ("deleted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_deleted_by_id_fkey" FOREIGN KEY ("deleted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_locked_by_id_fkey" FOREIGN KEY ("locked_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "versions" ADD CONSTRAINT "versions_restored_from_id_fkey" FOREIGN KEY ("restored_from_id") REFERENCES "versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

