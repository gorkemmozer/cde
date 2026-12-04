# ADR 0021 – Klasör aboneliği ve dosya etkinlikleri

- Durum: **Kabul edildi** (2026-12-04, dilim 2.10b)
- Kaynak: Forma yardımı – Subscribe to Folder, View File Activities (`docs/reference/forma-toc.md`)

## Karar

1. **Abonelik:** `folder_subscriptions` (klasör, kişi, `include_subfolders`). Görüntüle seviyesi
   yeter (Forma). Kapsam "yalnızca bu klasör" ya da "bu klasör ve tüm alt klasörleri"; alt klasör
   üstteki aboneliği "Abone (üst klasör)" olarak gösterir. Bırakmak yetki istemez (kendi satırı;
   yetkisi kalkmış kişi de bırakabilir). `folder.subscribe` / `folder.unsubscribe` denetim kaydı.
2. **Tetikleyici:** dosya yüklemenin tamamlanması (yeni dosya ya da yeni sürüm, klasör yükleme dahil)
   ve kopyalama (hedef klasör). Alıcılar transaction içinde `notifyFolderSubscribers` ile bulunur:
   klasöre ya da alt klasörleriyle bir üst klasöre abone, hâlâ üye, klasörde en az Görüntüle (çöpte
   değil); işlemi yapan hariç. Görünürlük bildirim anında yeniden hesaplanır; yetkisi kalkan aboneye
   gitmez.
3. **Birleştirme:** aynı kişinin aynı klasöre 50 sn içinde eklediği dosyalar tek `file.added`
   bildiriminde birleşir (sayı + en çok 20 ad); okunmuş ya da e-postası gitmiş bildirime eklenmez.
   Eşzamanlı yüklemeler aynı satıra `SELECT … FOR UPDATE` ile sırayla yazar. E-posta işi 60 sn
   gecikmeyle kuyruklanır (pencere kapanınca liste tamamdır); uzun bir klasör yükleme kişiye
   yaklaşık dakikada bir e-posta olur. Abonelik e-posta içindir: araç tercihi (Issues) uygulanmaz, istemeyen aboneliği bırakır.
4. **Etkinlikler:** ayrı tablo yok; `audit_logs`'tan dosyanın (`document`) ve sürümlerinin
   (`version`) kayıtları okunur (yeni indeks `entity_type, entity_id`). Listelenen eylemler
   `FILE_ACTIVITY_LABELS` (yükleme, kopya, güncel yap, ad, taşıma, kilit, silme/geri yükleme,
   öznitelik, görüntüleme, indirme). Düzenle seviyesi görür (Forma). Taşımada klasör adı yalnızca
   kişinin gezebildiği klasör için verilir. En yeni 2000 kayıt döner; süzgeç (kişi, eylem, tarih) ve
   dönem grupları (7 gün, 30 gün, 3 ay, daha eski) istemcide. CSV dışa aktarma istemcide
   (`neutralizeFormula`, BOM, süzgeç başlıkta; ad Forma biçiminde).

## Sonuçlar

- İşaretleme olayları etkinliklerde yok: yayımlanmamış işaretlemenin varlığı sızmasın diye
  (ADR 0014); gerekirse yalnızca yayımlanmışlar eklenir.
- E-postayla dışa aktarma bağlantısı (Forma) yapılmadı; liste 2000 kayıtla sınırlı.
