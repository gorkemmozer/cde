-- CreateTable
CREATE TABLE "issue_saved_filters" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "query" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "issue_saved_filters_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "issue_saved_filters_project_id_owner_id_idx" ON "issue_saved_filters"("project_id", "owner_id");

-- AddForeignKey
ALTER TABLE "issue_saved_filters" ADD CONSTRAINT "issue_saved_filters_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_saved_filters" ADD CONSTRAINT "issue_saved_filters_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
