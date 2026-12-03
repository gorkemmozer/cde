-- AlterTable
ALTER TABLE "tool_permissions" ADD COLUMN     "all_issue_types" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "issue_type_ids" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "issue_templates" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_search" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "type_id" UUID NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "issue_templates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "issue_templates_project_id_name_search_key" ON "issue_templates"("project_id", "name_search");

-- AddForeignKey
ALTER TABLE "issue_templates" ADD CONSTRAINT "issue_templates_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_templates" ADD CONSTRAINT "issue_templates_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "issue_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;
