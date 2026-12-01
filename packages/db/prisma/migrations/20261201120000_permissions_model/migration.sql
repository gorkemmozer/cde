-- AlterTable
ALTER TABLE "project_members" ADD COLUMN     "company_id" UUID,
ADD COLUMN     "is_admin" BOOLEAN NOT NULL DEFAULT false;

-- CreateEnum
CREATE TYPE "FolderLevel" AS ENUM ('none', 'view', 'download', 'upload', 'edit', 'manage');

-- CreateEnum
CREATE TYPE "PrincipalType" AS ENUM ('member', 'role', 'company', 'all');

-- CreateTable
CREATE TABLE "companies" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_search" TEXT NOT NULL,
    "trade" TEXT,
    "address" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_search" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_member_roles" (
    "project_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,

    CONSTRAINT "project_member_roles_pkey" PRIMARY KEY ("project_id","user_id","role_id")
);

-- CreateTable
CREATE TABLE "folder_permissions" (
    "id" UUID NOT NULL,
    "folder_id" UUID NOT NULL,
    "principal_type" "PrincipalType" NOT NULL,
    "principal_id" TEXT NOT NULL,
    "level" "FolderLevel" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "folder_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "companies_name_search_key" ON "companies"("name_search");

-- CreateIndex
CREATE UNIQUE INDEX "roles_name_search_key" ON "roles"("name_search");

-- CreateIndex
CREATE INDEX "project_member_roles_role_id_idx" ON "project_member_roles"("role_id");

-- CreateIndex
CREATE INDEX "folder_permissions_principal_type_principal_id_idx" ON "folder_permissions"("principal_type", "principal_id");

-- CreateIndex
CREATE UNIQUE INDEX "folder_permissions_folder_id_principal_type_principal_id_key" ON "folder_permissions"("folder_id", "principal_type", "principal_id");

-- AddForeignKey
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_member_roles" ADD CONSTRAINT "project_member_roles_project_id_user_id_fkey" FOREIGN KEY ("project_id", "user_id") REFERENCES "project_members"("project_id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_member_roles" ADD CONSTRAINT "project_member_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folder_permissions" ADD CONSTRAINT "folder_permissions_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "folders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Veri taşıma (ADR 0010 §7): bugünkü erişim korunur, "tüm üyeler" varsayılanı yazılmaz.
-- admin → proje yöneticisi
UPDATE "project_members" SET "is_admin" = ("role" = 'admin');

-- editor/viewer → kök klasörde kişiye edit/download
INSERT INTO "folder_permissions" ("id", "folder_id", "principal_type", "principal_id", "level")
SELECT gen_random_uuid(), f."id", 'member', m."user_id"::text,
       (CASE m."role" WHEN 'editor' THEN 'edit' ELSE 'download' END)::"FolderLevel"
FROM "project_members" m
JOIN "folders" f ON f."project_id" = m."project_id" AND f."parent_id" IS NULL
WHERE m."role" <> 'admin';

-- FolderGrant viewer/editor/admin → kişiye download/edit/manage (aynı klasörde yüksek olan kalır)
INSERT INTO "folder_permissions" ("id", "folder_id", "principal_type", "principal_id", "level")
SELECT gen_random_uuid(), g."folder_id", 'member', g."user_id"::text,
       (CASE g."role" WHEN 'admin' THEN 'manage' WHEN 'editor' THEN 'edit' ELSE 'download' END)::"FolderLevel"
FROM "folder_grants" g
ON CONFLICT ("folder_id", "principal_type", "principal_id")
DO UPDATE SET "level" = GREATEST("folder_permissions"."level", EXCLUDED."level");

-- DropForeignKey
ALTER TABLE "folder_grants" DROP CONSTRAINT "folder_grants_folder_id_fkey";

-- DropForeignKey
ALTER TABLE "folder_grants" DROP CONSTRAINT "folder_grants_user_id_fkey";

-- AlterTable
ALTER TABLE "project_members" DROP COLUMN "role";

-- DropTable
DROP TABLE "folder_grants";

-- DropEnum
DROP TYPE "ProjectRole";
