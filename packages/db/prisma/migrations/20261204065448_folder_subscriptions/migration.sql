-- CreateTable
CREATE TABLE "folder_subscriptions" (
    "folder_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "include_subfolders" BOOLEAN NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "folder_subscriptions_pkey" PRIMARY KEY ("folder_id","user_id")
);

-- CreateIndex
CREATE INDEX "folder_subscriptions_user_id_idx" ON "folder_subscriptions"("user_id");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_idx" ON "audit_logs"("entity_type", "entity_id");

-- AddForeignKey
ALTER TABLE "folder_subscriptions" ADD CONSTRAINT "folder_subscriptions_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "folders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folder_subscriptions" ADD CONSTRAINT "folder_subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
