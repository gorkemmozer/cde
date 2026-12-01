-- Keycloak email_verified (dilim 1.8a). Mevcut kullanıcılar bir sonraki girişlerinde güncellenir.
ALTER TABLE "users" ADD COLUMN     "email_verified" BOOLEAN NOT NULL DEFAULT false;
