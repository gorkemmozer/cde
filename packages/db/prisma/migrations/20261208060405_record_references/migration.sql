-- CreateTable
CREATE TABLE "record_references" (
    "id" UUID NOT NULL,
    "record_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "record_references_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "record_references_document_id_idx" ON "record_references"("document_id");

-- CreateIndex
CREATE UNIQUE INDEX "record_references_record_id_document_id_key" ON "record_references"("record_id", "document_id");

-- AddForeignKey
ALTER TABLE "record_references" ADD CONSTRAINT "record_references_record_id_fkey" FOREIGN KEY ("record_id") REFERENCES "records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "record_references" ADD CONSTRAINT "record_references_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "record_references" ADD CONSTRAINT "record_references_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
