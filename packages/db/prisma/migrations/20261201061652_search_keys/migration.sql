-- AlterTable
ALTER TABLE "documents" ADD COLUMN     "name_search" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "folders" ADD COLUMN     "name_search" TEXT NOT NULL DEFAULT '';

-- Mevcut kayıtlar için arama anahtarı (yeni kayıtlarda uygulama `searchKey` ile üretir).
-- Türkçe harfler önce eşlenir: PostgreSQL lower() İ/ı'yı doğru işlemez.
UPDATE "folders" SET "name_search" = lower(translate("name", 'İIıÇçŞşĞğÜüÖöÂâÎîÛû', 'iiiccssgguuooaaiiuu'));
UPDATE "documents" SET "name_search" = lower(translate("name", 'İIıÇçŞşĞğÜüÖöÂâÎîÛû', 'iiiccssgguuooaaiiuu'));
