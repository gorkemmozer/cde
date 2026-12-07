-- DropForeignKey
ALTER TABLE "rfis" DROP CONSTRAINT "rfis_type_id_fkey";

-- AddForeignKey
ALTER TABLE "rfis" ADD CONSTRAINT "rfis_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "rfi_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;
