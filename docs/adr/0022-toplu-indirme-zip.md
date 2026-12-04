# ADR 0022 – Toplu indirme (ZIP)

- Durum: **Kabul edildi** (2026-12-04, dilim 2.10c)
- Kaynak: Forma yardımı – Download Source Files (`docs/reference/forma-toc.md`)

## Karar

1. **ZIP API'de, akışla:** seçilen dosyalar ve klasör ağaçları S3'ten sırayla okunup `archiver`
   (8.0.0, `ZipArchive`) ile sıkıştırılmadan (`store`) yanıta yazılır; bellekte ya da diskte
   tutulmaz, aynı anda tek S3 bağlantısı açılır. Toplam 4 GiB ya da 65 535 girdi aşılırsa zip64.
   Adlar UTF-8 işaretli (Türkçe karakter). Tek dosya indirme presigned olarak kalır (ADR 0009).
   Worker'da ZIP üretip S3'e yazma seçilmedi: ikinci kopya, temizlik ve bekleme gerektirir.
2. **İki adım, tek kullanımlık bilet:** tarayıcı büyük dosyayı `fetch` + blob ile değil gezinmeyle
   indirmeli; gezinme `Authorization` başlığı gönderemez. Bu yüzden kimlikli
   `POST /projects/:id/zip-downloads` 5 dakikalık bilet (`download_tickets`, yalnızca SHA-256 özeti)
   döner; `GET /downloads/:bilet` herkese açık rotadır (`config: { public: true }`, IP hız sınırı),
   bileti koşullu güncellemeyle bir kez kullanır. Yetki ve plan indirme başlarken bilet sahibi adına
   **yeniden** hesaplanır (bu arada yetkisi kalkan indiremez).
3. **Kapsam ve yetki:** dosyanın klasöründe İndir (Görüntüle + İndir) seviyesi; görünmeyen 404,
   seviyesi yetmeyen 403. Klasör seçilince görünür ve indirilebilir alt klasörleri, silinmemiş
   dosyaların güncel sürümüyle iner; boş klasörler dizin girdisi olur. Doğrudan seçilen dosya ZIP
   kökünde, klasördeki kopyası tekrarlanmaz. Sınır: 1000 dosya, 10 GB.
4. **Adlar:** geçersiz karakterler (`<>:"/\|?*`, denetim) `_` (Forma); aynı yol büyük/küçük harf
   duyarsız tekrar ederse " (2)". Doğrudan seçilen dosyaların adına en çok 5 değer eklenebilir
   (sistem: sürüm, son değişiklik, sürümü ekleyen, boyut; ya da dosya öznitelikleri), ayraç `_ - .`.
5. **Denetim:** bilet `download.ticket`, indirme `download.zip` ve her dosya için `version.download`
   (dosya etkinliklerinde "İndirildi").

## Sonuçlar

- Akış ortada koparsa (S3 hatası, bağlantı) istemci yarım ve bozuk ZIP alır (uzunluk başlığı yok);
  günlüğe yazılır. Bilet tükenmiştir, kullanıcı yeniden indirir.
- İşaretlemeli PDF dışa aktarma (2.10d) aynı bilet ve akış altyapısını kullanabilir.
