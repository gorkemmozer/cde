-- AlterTable
ALTER TABLE "projects" ADD COLUMN     "address_line" TEXT,
ADD COLUMN     "city" TEXT,
ADD COLUMN     "country" TEXT,
ADD COLUMN     "end_date" DATE,
ADD COLUMN     "image_key" TEXT,
ADD COLUMN     "image_updated_at" TIMESTAMP(3),
ADD COLUMN     "postal_code" TEXT,
ADD COLUMN     "region" TEXT,
ADD COLUMN     "start_date" DATE,
ADD COLUMN     "time_zone" TEXT NOT NULL DEFAULT 'Europe/Istanbul',
ADD COLUMN     "type" TEXT;
