# ADR 0008 – Veri modeli ve yetkilendirme

- Durum: Kabul edildi; **yetkilendirme bölümü ADR 0010 ile değişti** (`FolderGrant` ve proje rolleri 1.7a'da kalktı)
- Tarih: 2026-11-30

## Veri modeli

`Project` → `ProjectMember(role)`; `Folder` ağacı (her projenin tek kök klasörü,
`parentId = null`, adı "Proje Dosyaları") → `Document` → `Version` → `Derivative`;
`FolderGrant` (klasör bazlı ek rol); `AuditLog`.

- Kimlikler UUIDv7 (zamana göre sıralı). Proje kodu benzersiz ve büyük harf.
- Aynı klasörde aynı klasör/doküman adı tek (`@@unique([parentId, name])`,
  `@@unique([folderId, name])`). Kökün tekliği uygulamada (proje oluşturma transaction'ı).
- `Version.number` doküman içinde 1'den artar; `Derivative` `(versionId, kind)` başına tektir
  ve üzerine yazılır (ADR 0006: çıktı bayt düzeyinde deterministik değil).
- `AuditLog` proje silinse de kalır (`projectId` null olur).

## Yetkilendirme

- **Roller:** `admin` (Yönetici), `editor` (Düzenleyici), `viewer` (Görüntüleyici).
  İşlem → en düşük rol tablosu `packages/shared/src/permissions.ts` (`ACTION_MIN_ROLE`);
  API ve web aynı `can()` fonksiyonunu kullanır.
- **Klasör yetkisi yalnızca yükseltir:** etkin rol = max(proje rolü, klasör ve üst
  klasörlerindeki `FolderGrant`). Proje üyesi olmayana klasör yetkisi erişim vermez; üyelikten
  çıkarılınca o projedeki klasör yetkileri silinir. Klasörü belirli rollerden _gizleme_
  (kısıtlama) bu modelde yok; ihtiyaç doğarsa ayrı karar.
- **Proje oluşturma** Keycloak realm rolü `project-creator` ile (token `realm_access.roles`).
  Proje açan kişi o projenin yöneticisi olur.
- **Son yönetici** rolü düşürülemez ve projeden çıkarılamaz (409 `last_admin`).
- **Üye ekleme** e-postayla, yalnızca en az bir kez giriş yapmış kullanıcılar (uygulamada
  kaydı olan). Keycloak'tan kullanıcı arama/davet ileride.
- **Sızdırmama:** üye olmayan için proje/klasör 404; üye ama yetkisiz için 403.

## Uygulama

- `requireProjectAccess` / `requireFolderAccess` her rotanın başında çağrılır; rol hesabı tek
  yerde. Klasör zinciri şimdilik üst klasörlere tek tek sorguyla yürür (derinlik küçük);
  gerekirse özyinelemeli sorguya çevrilir.
- Veri değiştiren işlemler ve `audit()` kaydı aynı transaction'da.
- Davranış `apps/api/src/projects.int.test.ts` ile gerçek veritabanında test edilir; üç yetki
  kuralı bilerek bozulduğunda testlerin kırıldığı doğrulandı.
