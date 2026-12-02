-- CreateTable
CREATE TABLE "issue_placements" (
    "record_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "page" INTEGER,
    "x" DOUBLE PRECISION,
    "y" DOUBLE PRECISION,
    "data" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "issue_placements_pkey" PRIMARY KEY ("record_id")
);

-- CreateIndex
CREATE INDEX "issue_placements_document_id_idx" ON "issue_placements"("document_id");

-- AddForeignKey
ALTER TABLE "issue_placements" ADD CONSTRAINT "issue_placements_record_id_fkey" FOREIGN KEY ("record_id") REFERENCES "records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_placements" ADD CONSTRAINT "issue_placements_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_placements" ADD CONSTRAINT "issue_placements_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

