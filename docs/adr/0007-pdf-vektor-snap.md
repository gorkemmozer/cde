# ADR 0007 – PDF görüntüleme, vektör snap ve ölçek kalibrasyonu

- Durum: **Kısmen geçersiz** (2026-11-30) – kullanıcı kararıyla PDF'te ölçü alınmayacak. PDF
  görüntüleme (pdf.js, tile çizim, `/Rotate`) kararı geçerli; kalibrasyon, vektör snap ve ölçü
  kısımları **DWG ölçüsü (Faz 2) için referans** olarak saklanır.
- Tarih: 2026-11-30
- Spike kodu: `spikes/pdf-snap/`

## Karar

- **pdfjs-dist 6.5.438** ile görüntüleme; snap için segmentler pdf.js operatör listesinden
  (`constructPath` → `[op, [DrawOPS dizisi], minMax]`, `save/restore/transform` ile CTM yığını)
  tarayıcıda çıkarılır ve **Flatbush 4.9.0** ile indekslenir. Sunucuda ayrı türev gerekmez.
- **Ölçü yalnızca kalibrasyonla güvenilirdir.** Paftadaki "1/100" yazısına güvenilmez; kullanıcı
  bilinen bir ölçüyü seçip kalibre eder, oran sayfa başına saklanır (Faz 1 planındaki gibi).
- Yakın zoom'da tüm sayfa değil **görünen bölge (tile)** çizilir.

## Ölçümler – `561-MHT-STR-DW-HMB-...-S108.pdf`

Tek sayfa, 841×1819 mm, `/Rotate 90`, PDF24/Ghostscript çıktısı, ölçü birimi **cm**.

|                                             | Sonuç                                                            |
| ------------------------------------------- | ---------------------------------------------------------------- |
| Operatör listesi (pdf.js)                   | ~0,8 sn (Node ve tarayıcı benzer)                                |
| Segment çıkarma + indeks                    | ~0,25 sn → 45.349 tekil segment, 99.946 snap noktası (uç + orta) |
| Snap sorgusu                                | 3,4 µs                                                           |
| Bellek                                      | ~105 MB heap                                                     |
| Çizim: tüm sayfa ekrana sığmış              | 0,5–1,1 sn                                                       |
| Çizim: 4× zoom tam sayfa (5156×2384 canvas) | 0,9 sn                                                           |
| Çizim: 16×/32× zoom, ekran boyu tile        | ~0,25 sn                                                         |

## Doğruluk

Ölçü yazısı (cm) ↔ yazıyı çevreleyen iki tik işareti arası mesafe × 100:

- **Kalibrasyonsuz** (1/100 varsayımı): ölçülen/yazı oranı medyanı **0,990** — pafta
  sistematik olarak ~%1 küçük (muhtemelen yazdırma sırasında sayfaya sığdırma). 461 ölçünün
  hepsi bu orandan ±%0,5 içinde; yani hata rastgele değil, ölçek hatası.
- **Tek ölçüyle kalibrasyon** (1A–1B aks arası "769"): **461/461 ölçü ±%0,5 içinde**, ortalama
  hata %0,09, en büyük %0,48 (yazıların yuvarlanması). Faz 1 bitti tanımı (%0,5) sağlanıyor.
- 22 yazı eşleştirme sezgiselinin yanlış ölçü çizgisini seçtiği durumlar (oran ±%2 dışı).

## Tasarım sonuçları (Faz 1)

- **Kalibrasyon akışı zorunlu:** sayfa açıldığında ölçü aracı "kalibre edilmedi" uyarısıyla
  çalışır; kalibrasyon `(versionId, sayfa)` için birim + oran olarak kaydedilir. Ölçek
  yazısından öneri yapılabilir ama varsayılan kabul edilmez.
- **Birim:** paftalar cm veya mm olabilir; kalibrasyonda birim seçilir.
- **Sayfa döndürme:** `/Rotate` pdf.js viewport'u ile uygulanır; snap/ölçü PDF koordinatında
  (döndürmeden bağımsız) tutulur, ekran ↔ PDF dönüşümü `convertToPdfPoint` ile.
- **Snap gürültüsü:** kesikli çizgiler tek tek parça (`setDash` yok); segmentlerin %53'ü
  kağıtta < 1,5 mm. Eş doğrusal ve aralığı < 3 mm parçalar birleştirilir (45 bin → 25 bin);
  snap önceliği: gerçek uç/köşe > kesişim > orta nokta > kenar; kısa parçaların uçları
  öncelik almaz.
- **Çizim:** ekran ölçeğinde tüm sayfa, yakın zoom'da görünen bölge tile olarak; canvas
  boyut sınırı (32×'te sayfa 41.248 px) bu yüzden sorun olmaz.
- İndeks kurulumu (~0,25 sn) gerekirse Web Worker'a taşınır; çok sayfalı/büyük PDF'lerde
  sunucuda türev olarak üretmek seçenek olarak kalır.

## Açık noktalar

- Kesişim (iki çizginin kesiştiği nokta) snap'i spike'ta yok; viewer2d'de eklenecek.
- Tek örnek pafta ile ölçüldü; farklı kaynaklı PDF'ler (Revit, doğrudan AutoCAD plot,
  taranmış) Faz 1'de `samples/`'a eklenip aynı testlerle doğrulanmalı.
