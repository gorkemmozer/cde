-- CreateTable
CREATE TABLE "stamp_templates" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_search" TEXT NOT NULL,
    "elements" JSONB NOT NULL,
    "style" JSONB NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stamp_templates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stamp_templates_project_id_idx" ON "stamp_templates"("project_id");

-- AddForeignKey
ALTER TABLE "stamp_templates" ADD CONSTRAINT "stamp_templates_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stamp_templates" ADD CONSTRAINT "stamp_templates_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
