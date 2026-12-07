-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ParticipantKind" ADD VALUE 'manager';
ALTER TYPE "ParticipantKind" ADD VALUE 'coordinator';
ALTER TYPE "ParticipantKind" ADD VALUE 'reviewer';
ALTER TYPE "ParticipantKind" ADD VALUE 'optional_reviewer';

-- AlterEnum
ALTER TYPE "Tool" ADD VALUE 'rfis';

-- AlterTable
ALTER TABLE "notification_settings" ADD COLUMN     "rfis" TEXT NOT NULL DEFAULT 'immediate';

-- CreateTable
CREATE TABLE "rfi_types" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_search" TEXT NOT NULL,
    "workflow" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "defaults" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rfi_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rfis" (
    "record_id" UUID NOT NULL,
    "type_id" UUID NOT NULL,
    "workflow" TEXT NOT NULL,
    "holder" TEXT,
    "question" TEXT NOT NULL,
    "suggested_answer" TEXT,
    "official_response" TEXT,
    "official_response_at" TIMESTAMP(3),
    "official_by_id" UUID,
    "skipped" UUID[] DEFAULT ARRAY[]::UUID[],
    "reopen_to" JSONB,
    "due_date" DATE,
    "location_id" UUID,
    "location_detail" TEXT,
    "cost_impact" TEXT,
    "schedule_impact" TEXT,
    "priority" TEXT,
    "discipline" TEXT,
    "category" TEXT,
    "external_id" TEXT,
    "submitted_at" TIMESTAMP(3),
    "closed_at" TIMESTAMP(3),

    CONSTRAINT "rfis_pkey" PRIMARY KEY ("record_id")
);

-- CreateTable
CREATE TABLE "rfi_responses" (
    "id" UUID NOT NULL,
    "record_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rfi_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rfi_settings" (
    "project_id" UUID NOT NULL,
    "reopen_closed" BOOLEAN NOT NULL DEFAULT false,
    "closed_visible_to_all" BOOLEAN NOT NULL DEFAULT true,
    "open_visible_to_reviewers" BOOLEAN NOT NULL DEFAULT true,
    "edit_official_response" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rfi_settings_pkey" PRIMARY KEY ("project_id")
);

-- CreateIndex
CREATE INDEX "rfi_types_project_id_idx" ON "rfi_types"("project_id");

-- CreateIndex
CREATE INDEX "rfis_type_id_idx" ON "rfis"("type_id");

-- CreateIndex
CREATE INDEX "rfis_location_id_idx" ON "rfis"("location_id");

-- CreateIndex
CREATE INDEX "rfis_due_date_idx" ON "rfis"("due_date");

-- CreateIndex
CREATE UNIQUE INDEX "rfi_responses_record_id_author_id_key" ON "rfi_responses"("record_id", "author_id");

-- AddForeignKey
ALTER TABLE "rfi_types" ADD CONSTRAINT "rfi_types_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfis" ADD CONSTRAINT "rfis_record_id_fkey" FOREIGN KEY ("record_id") REFERENCES "records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfis" ADD CONSTRAINT "rfis_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "rfi_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfis" ADD CONSTRAINT "rfis_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfi_responses" ADD CONSTRAINT "rfi_responses_record_id_fkey" FOREIGN KEY ("record_id") REFERENCES "records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfi_responses" ADD CONSTRAINT "rfi_responses_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfi_settings" ADD CONSTRAINT "rfi_settings_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
