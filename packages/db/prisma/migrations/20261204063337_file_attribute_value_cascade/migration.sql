-- DropForeignKey
ALTER TABLE "version_attribute_values" DROP CONSTRAINT "version_attribute_values_attribute_id_fkey";

-- AddForeignKey
ALTER TABLE "version_attribute_values" ADD CONSTRAINT "version_attribute_values_attribute_id_fkey" FOREIGN KEY ("attribute_id") REFERENCES "file_attributes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
