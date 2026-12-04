-- AlterTable
ALTER TABLE "folders" ADD COLUMN     "own_attributes" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "file_attributes" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_search" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "options" TEXT[],
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "file_attributes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "folder_attributes" (
    "folder_id" UUID NOT NULL,
    "attribute_id" UUID NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "folder_attributes_pkey" PRIMARY KEY ("folder_id","attribute_id")
);

-- CreateTable
CREATE TABLE "version_attribute_values" (
    "version_id" UUID NOT NULL,
    "attribute_id" UUID NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "version_attribute_values_pkey" PRIMARY KEY ("version_id","attribute_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "file_attributes_project_id_name_search_key" ON "file_attributes"("project_id", "name_search");

-- CreateIndex
CREATE INDEX "version_attribute_values_attribute_id_idx" ON "version_attribute_values"("attribute_id");

-- AddForeignKey
ALTER TABLE "file_attributes" ADD CONSTRAINT "file_attributes_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folder_attributes" ADD CONSTRAINT "folder_attributes_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "folders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folder_attributes" ADD CONSTRAINT "folder_attributes_attribute_id_fkey" FOREIGN KEY ("attribute_id") REFERENCES "file_attributes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "version_attribute_values" ADD CONSTRAINT "version_attribute_values_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "version_attribute_values" ADD CONSTRAINT "version_attribute_values_attribute_id_fkey" FOREIGN KEY ("attribute_id") REFERENCES "file_attributes"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
