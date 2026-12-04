# ADR 0023 – İşaretlemeli PDF dışa aktarma

- Durum: **Kabul edildi** (2026-12-04, dilim 2.10d)
- Kaynak: Forma yardımı – Export Files (`docs/reference/forma-toc.md`)

## Karar

1. **Sunucuda, pdf-lib ile içeriğe çizim:** işaretlemeler ve Issue pinleri sayfa içerik akışının
   sonuna vektör olarak eklenir (PDF notu değil; her görüntüleyicide aynı görünür). PDF'teki mevcut
   notların altında kalabilir (Forma'da da öyle). Kütüphaneler: `pdf-lib` 1.17.1, `@pdf-lib/fontkit`
   1.1.1; yazı tipi Noto Sans (raporlarla aynı) **tam gömülür**: pdf-lib alt kümelemesi glifleri
   düşürüyordu.
2. **Koordinatlar:** işaretleme ve pin oranları görünen sayfa yönündedir (ADR 0014). Şekiller
   görüntüleyicideki SVG ile aynı biçimde görünen sayfa uzayında (ölçek 1) kurulur ve tek matrisle
   (`displayMatrix`) PDF kullanıcı birimine taşınır; kutu pdf.js gibi kırpma ∩ medya kutusu. Dört
   `/Rotate` değeri için pdf.js görünüm dönüşümüyle birim testte karşılaştırılır.
3. **Seçenekler (Forma):** yayımlanmış işaretlemeler, kendi yayımlanmamışlarım, yayımlanmış ve taslak
   Issue pinleri. Görünürlük görüntüleyicideki kurallarla aynı (`canMarkup`, `canViewRecord` +
   `issueState`); silinen Issue'nun işaretlemesi çıkmaz; başka sürüme konmuş pin soluk çizilir.
4. **Akış:** ZIP ile aynı tek kullanımlık bilet (ADR 0022), bilette `kind: 'pdf'`. Tek dosya PDF,
   birden çoğu ZIP olarak iner. Yetki ve plan indirmede yeniden hesaplanır. Okunamayan PDF (parola,
   bozuk, sayfasız): tek dosyada 422, ZIP'te "Dışa aktarma hataları.txt" listesi.
5. **Sınırlar:** yalnızca PDF; 50 dosya, dosya başına 200 MB, toplam 1 GB (PDF bellekte işlenir,
   dosyalar sırayla). İndir seviyesi gerekir. Denetim: `download.pdf_export`, her dosya için
   `version.export` (dosya etkinliklerinde "Dışa aktarıldı"). Dosya adına öznitelik ekleme ZIP'teki
   gibi.

## Sonuçlar

- İşlem API sürecinde yapılır; çok büyük paftalarda CPU/bellek yükü artarsa worker'a taşınır.
- DWG/RVT 2B görünümlerinin dışa aktarımı 2.8 (DWG görüntüleyici) sonrasına kalır. Damgalar (2.10e)
  bu çizim altyapısını kullanır.
