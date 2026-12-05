# ADR 0028 – Konumlar

- Durum: **Kabul edildi** (2026-12-05, dilim 2.11c)
- Kaynak: Forma/ACC "Locations" başlıkları (`docs/reference/forma-toc.md`)

## Karar

1. **Model:** proje başına ağaç, `locations` (üst kimliği, ad, `name_search`, kardeş sırası
   `position`). En çok 5000 düğüm, 10 düzey, ad 100 karakter; adda `>` yok (yol ayracı). Kardeşler
   arasında ad tekil (`searchKey`, büyük/küçük harf ve aksan yok sayılır; 409).
2. **Yetki:** liste her üyeye (`project.read`), değişiklik proje yöneticisine (`project.manage`).
   Konum kurum düzeyi değil, proje düzeyidir.
3. **Düzenleme:** `POST /projects/:id/locations`, `PATCH /locations/:id` (ad, üst, sıra; kendi alt
   ağacına taşınamaz; taşımada alt ağacın yüksekliği derinlik sınırına sayılır; kardeşler yeniden
   numaralanır), `DELETE /locations/:id` (alt ağaçla birlikte). Eşzamanlı değişiklik proje başına
   advisory lock ile sıraya girer.
4. **Silme:** alt ağaçtaki bir konum herhangi bir Issue'da (silinmiş olanlar dahil) kullanılıyorsa 409. Issue'daki FK `SET NULL` yalnızca güvenlik ağıdır.
5. **İçe/dışa aktarma:** metin; satır başına konum, girinti (sekme ya da iki boşluk = bir düzey) ya
   da `A Blok > 1. Kat` yolu. İçe aktarma var olanla birleşir (aynı yol yeniden oluşmaz) ve
   `{ created, existing }` döner; hatalı girintide hiçbir şey yazılmaz. Dışa aktarma aynı biçimde
   (sekmeli), istemcide üretilir.
6. **Issue:** `issues.location_id`; standart alan `location` (tipte zorunlu/gizli yapılabilir).
   API Issue'da `location: { id, path, ids }` döner (yol her okumada güncel addan; konum yeniden
   adlandırılınca Issue yeni yolu gösterir). Süzgeç `locationIds` alt konumları kapsar (`ids` kökten
   konuma kimlikler). Değişiklik kaydı yol metniyle. Raporlarda "Konum" sütunu. "Konum ayrıntısı"
   serbest metin olarak kalır.
7. **Denetim:** `location.create/update/delete/import` (işlem kaydında "Proje ayarları").

## Sonuçlar

- Şablonlar konum taşımaz (konum Issue'ya özgüdür).
- Paftaya bağlama ve QR (Forma) sonraya; Forms/RFI gelince aynı tabloyu kullanır.
