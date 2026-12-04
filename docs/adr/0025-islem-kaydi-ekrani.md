# ADR 0025 – Proje işlem kaydı ekranı

- Durum: **Kabul edildi** (2026-12-04, dilim 2.11a)
- Kaynak: Forma/ACC proje yönetimi (yardım içindekilerinde ayrıntı yok); kayıtlar ADR 0008'den beri
  `audit_logs`'ta

## Karar

1. **Yalnızca proje yöneticisi** (`project.manage`) görür ve dışa aktarır: kayıt her klasörün ve
   aracın işlemlerini içerir (görünmeyen klasörler dahil), bu yüzden klasör seviyesiyle süzülmez.
2. **Sunucuda süzme ve sayfalama:** kişi, kategori, tarih (Türkiye saatiyle gün, UTC+3); kimliğe göre
   yeniden eskiye, 100'lük sayfa, imleç (`cursor` = son kaydın kimliği). Kategoriler eylem öneklerinden
   (`ACTIVITY_CATEGORY_PREFIXES`); veritabanı süzgeci daha uzun önekleri başka kategoriye bırakır
   (`activityCategoryFilter`, ör. `folder.permission.` Yetkiler'dir, Klasörler değil) — sonuç
   `activityCategory` ile birebir aynı olduğu birim testte bilinen her eylem için denetlenir.
3. **Okunur satır:** Türkçe eylem adı (`ACTIVITY_ACTION_LABELS`, bilinmeyen eylem kodu), hedefin adı
   türüne göre toplu sorguyla (dosya, sürüm, klasör, Issue, kişi, işaretleme, şablon, öznitelik,
   proje; silinmişse kayıttaki ad), kısa ayrıntı (`activityDetails`: ad değişikliği, sürüm, seviye,
   dosya sayısı…).
4. **CSV:** `POST /projects/:id/activity/export` (süzgeç gövdede; web `apiDownload`), en çok 50 000
   satır, BOM + noktalı virgül, hücreler `neutralizeFormula`. Dışa aktarma da kayda geçer
   (`activity.export`).
5. **Çıkarılan üyenin kilitleri:** üye projeden çıkarılınca kilitlediği dosyalar aynı transaction'da
   açılır (aksi halde yalnızca Yönet seviyesi açabilirdi); her dosya için `document.unlock`
   (`reason: member_removed`), `member.remove` verisinde açılan kilit sayısı.

## Sonuçlar

- Kayıt silinmez/kırpılmaz; büyüdükçe `(project_id, created_at)` ve kimlik sırası yeterli. Saklama
  süresi ve arşivleme gerekirse ayrı karar.
- Proje ayarları ve bildirim tercihleri 2.11b'de, konumlar 2.11c'de.
