# ADR 0015 – Issue ayarları ve alanlar

- Durum: **Kabul edildi** (2026-12-03, dilim 2.6a; kullanıcı kararları: rapor sunucuda PDF, Excel
  içe aktarma şimdilik yok, 2.6 a/b/c olarak bölünür)
- Kaynak: Forma yardımı – Issue Statuses Settings, Issue Root Causes, Custom Attributes, Manage
  Fields in Issue Types (`docs/reference/forma-toc.md`)

## Bağlam

Forma'da Issue yöneticisi hangi durumların kullanılacağını seçer, kök neden listesini ve özel
alanları (custom attributes) tanımlar, her tip için alanları zorunlu ya da gizli yapar ve özel
alanları tipe ekler. Zorunlu alanı eksik Issue yayımlanamaz, taslak kaydedilebilir.

## Karar

1. **Ayar proje başınadır** ve yalnızca araç yöneticisi (`admin`: proje yöneticisi) değiştirir;
   okuma (`GET /projects/:id/issue-config`) her üyeye açıktır, form tek istekle kurulur. Her
   değişiklik `audit()` ile.
2. **Durumlar:** `issue_settings.active_statuses`; Taslak, Açık, Kapalı kapatılamaz. Pasif duruma
   geçilemez (`canChangeIssueStatus(…, active)`); o durumdaki Issue durumunu korur ve süzgeçte bulunur.
3. **Kök nedenler:** kategori + neden, ilk erişimde Türkçe varsayılanlar bir kez kurulur
   (`rootCausesSeeded`; yönetici hepsini silse de geri gelmez). Kullanılan silinmez (409), pasife
   alınır; pasif değer var olan Issue'da kalır, yeni seçimde reddedilir. FK `NoAction`: proje
   silinirken zincirleme silme engellenmez.
4. **Özel alanlar** proje düzeyindedir (metin, paragraf, sayı, tarih, liste, çoklu liste) ve tiplere
   `issue_types.fields.custom` ile eklenir. Değerler `issues.custom` JSON'unda (alan kimliği → değer);
   ayrı tablo yerine JSON seçildi: alan sayısı az, süzgeç/rapor (2.6c) uygulamada yapılır. Değer
   yalnızca tipteki, etkin alana yazılır ve türüne göre doğrulanır; güncelleme birleştirir, `null`
   siler. Tip değişince ya da alan tipten çıkınca değer silinmez (çekmecede görünür). Değeri girilmiş
   ya da bir tipte kullanılan alan silinmez (409).
5. **Tip başına alanlar:** `{ required, hidden, custom }`. Başlık, tip, durum her zaman zorunlu ve
   görünür. Gizli alan zorunlu olamaz; gizlenen alanın verisi silinmez.
6. **Zorunluluk** (`missingRequiredFields`): yeni Issue yayımlanırken ya da taslaktan çıkarken eksik
   alan 400 `required_fields` (Türkçe alan adlarıyla). Yayımlanmış Issue'yu düzenlemede yalnızca
   **yeni** eksik reddedilir: kural sonradan geldiğinde eski Issue'lar kilitlenmez ve yalnızca durum
   değiştiren atanan engellenmez.
7. Etkinlik kaydı kök nedeni ve özel alanı adıyla yazar (`field: 'custom', label`).

## Sonuçlar

- Özel alanda süzgeç, sıralama ve dışa aktarma 2.6c'de; tipe göre görünürlük ve şablonlar 2.6b'de.
- RFI ve Forms özel alanları aynı yapıyı (alan tanımı + kayıtta JSON değer) kullanabilir.
- Alan seçeneği kaldırılırsa eski değer saklanır ve formda seçenek olarak görünür.
