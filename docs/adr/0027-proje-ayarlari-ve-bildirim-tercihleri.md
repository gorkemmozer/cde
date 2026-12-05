# ADR 0027 – Proje ayarları ve bildirim e-posta tercihleri

- Durum: **Kabul edildi** (2026-12-05, dilim 2.11b)
- Kaynak: Forma/ACC proje ayarları ve "… Notifications" başlıkları (`docs/reference/forma-toc.md`)

## Karar

1. **Proje bilgileri** `projects` tablosunda: ad, kod (değişebilir, tekil; 409), açıklama, tür
   (`PROJECT_TYPES`), adres (satır, şehir, il/bölge, posta kodu, ülke), saat dilimi (IANA, varsayılan
   `Europe/Istanbul`), başlangıç/bitiş (tarih; başlangıç bitişten sonra olamaz — kayıtlı değerle
   birlikte denetlenir), görsel. `PATCH /projects/:id` yalnızca proje yöneticisi, verilmeyen alan
   değişmez; denetim `project.update` (değişen alan adları).
2. **Görsel:** en çok 2 MB, base64 JSON (`PUT /projects/:id/image`, rota düzeyinde `bodyLimit`); tür
   istemciden değil baytlardan (`sniffImageType`: PNG, JPEG, WebP; SVG reddedilir). Dosyalar
   bucket'ında `projects/<id>/image-<uuid>.<uzantı>`; değişince eskisi silinir. Gösterim kısa ömürlü
   `presignView` adresiyle (`GET …/image-url`, üyelere), türü anahtarın uzantısı sabitler.
3. **Saat dilimi kullanımı:** işlem kaydının gün sınırları (`zonedDayStart`, yaz saati geçişinde de
   doğru) ve damgadaki onay zamanı projenin saat diliminde. ADR 0024/0025'teki sabit Türkiye saati
   varsayılan olarak kalır.
4. **E-posta ayarları (kişi):** `notification_settings` — konu başına (Issues, klasör abonelikleri)
   **anında / günlük özet / kapalı** ve özet saati. Satır yoksa anında; Issues için 2.2'deki
   `notification_preferences` "kapalı" ise kapalı sayılır (veri taşıma yerine geriye dönük okuma).
   Eski `/me/notification-preferences` uç noktası kaldırıldı; zil "E-posta ayarları" penceresi açar.
5. **Proje geneli anahtar:** `projects.email_notifications`; kapalıyken o projenin bildirimleri yalnızca
   uygulama içinde (zil). Mod bildirim oluşturulurken uygulanır (`emailModes`, `emailFields`).
6. **Günlük özet:** özet bildirimi `email_digest` ile işaretlenir; anında kuyruğa ve tarama
   kuyruğuna girmez. Worker 10 dakikada bir `sendDigests`: kişinin özet saatinde (varsayılan saat
   dilimi) ve son 20 saatte özet almamışsa bekleyenleri projeye göre gruplu tek e-postada gönderir,
   `last_digest_at` yazar. Gönderim hatasında hiçbir şey işaretlenmez.

## Sonuçlar

- Kişinin saat dilimi yok; özet saati varsayılan saat dilimindedir.
- Özet en çok 100 satır listeler (fazlası sayıyla).
