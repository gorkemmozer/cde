-- AlterTable
ALTER TABLE "issue_types" ADD COLUMN     "fields" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "issues" ADD COLUMN     "custom" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "root_cause_id" UUID;

-- CreateTable
CREATE TABLE "issue_settings" (
    "project_id" UUID NOT NULL,
    "active_statuses" TEXT[],
    "root_causes_seeded" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "issue_settings_pkey" PRIMARY KEY ("project_id")
);

-- CreateTable
CREATE TABLE "issue_root_cause_categories" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_search" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "issue_root_cause_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "issue_root_causes" (
    "id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_search" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "issue_root_causes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "issue_custom_fields" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_search" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "options" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "issue_custom_fields_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "issue_root_cause_categories_project_id_name_search_key" ON "issue_root_cause_categories"("project_id", "name_search");

-- CreateIndex
CREATE UNIQUE INDEX "issue_root_causes_category_id_name_search_key" ON "issue_root_causes"("category_id", "name_search");

-- CreateIndex
CREATE UNIQUE INDEX "issue_custom_fields_project_id_name_search_key" ON "issue_custom_fields"("project_id", "name_search");

-- CreateIndex
CREATE INDEX "issues_root_cause_id_idx" ON "issues"("root_cause_id");

-- AddForeignKey
ALTER TABLE "issues" ADD CONSTRAINT "issues_root_cause_id_fkey" FOREIGN KEY ("root_cause_id") REFERENCES "issue_root_causes"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_settings" ADD CONSTRAINT "issue_settings_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_root_cause_categories" ADD CONSTRAINT "issue_root_cause_categories_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_root_causes" ADD CONSTRAINT "issue_root_causes_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "issue_root_cause_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_custom_fields" ADD CONSTRAINT "issue_custom_fields_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
