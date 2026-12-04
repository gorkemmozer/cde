# ADR 0024 – Damgalar

- Durum: **Kabul edildi** (2026-12-04, dilim 2.10e)
- Kaynak: Forma yardımı – Work with Stamps (`docs/reference/forma-toc.md`)

## Karar

1. **Şablon proje düzeyinde:** `stamp_templates` (ad, öğeler ve stil JSON). Öğeler sabit sırada:
   şirket adı, damga başlığı (zorunlu), onay durumu (seçenek listesi), yorumlar, onaylayan ve tarih,
   yasal açıklama; her biri en çok bir kez. Yorum ve yasal açıklama şablonda boşsa yerleştiren yazar.
   Stil: renk, saydamlık, kenar kalınlığı, köşe (yuvarlak/köşeli), hizalama. Öğe sırasını sürükleyerek
   değiştirme (Forma) yapılmadı.
2. **Yetki (Forma):** şablon oluşturmak ve damga yerleştirmek Oluştur + Yükle seviyesi ister
   (`canPlaceStamp`; şablon için görünür bir klasörde bu seviye ya da proje yöneticisi). Şablonu
   yalnızca oluşturan ve proje yöneticisi düzenler/siler. Liste her üyeye açık.
3. **Yerleştirilen damga bir işaretlemedir** (`kind: 'stamp'`, ADR 0014): yalnızca
   `POST /versions/:id/stamps` ile oluşur; içerik sunucuda çözülüp şekle **dondurulur** (şirket adı
   üyenin şirketi, onaylayan adı ve Türkiye saatiyle zaman, şablon adı). Şablon sonradan değişse ya da
   silinse de damga aynı kalır. Görünürlük ve silme işaretleme kurallarıyla.
4. **Değişmezlik (Forma):** yayımlanmış oluşur; yayımdan kaldırılamaz, stili ve içeriği değişmez,
   boyutlandırılamaz, yalnızca taşınır (`PATCH` yalnızca ötelemeyi kabul eder: `sameStampMove`).
   Yeni sürüme aktarılmaz (`promoteMarkups` damgaları atlar): onay o sürüme aittir.
5. **Çizim:** satırlar ve boyut `stampTextLines` / `stampBoxSize` (`@cde/shared`) ile görüntüleyicide,
   önizlemede ve PDF dışa aktarmada (ADR 0023) aynı. Yerleştirmede tıklanan nokta sol üst köşedir;
   kutu boyutu içerikten hesaplanıp sayfa oranına çevrilir.

## Sonuçlar

- Damga kopyalama/yapıştırma (sayfadan sayfaya) ve referans ekleme yapılmadı.
- Reviews (Faz 3) onay adımında damga kullanılabilir.
