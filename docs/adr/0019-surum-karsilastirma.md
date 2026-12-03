# ADR 0019 – 2B sürüm karşılaştırma

- Durum: **Kabul edildi** (2026-12-03, dilim 2.9)
- Kaynak: Forma yardımı – Compare Files (`docs/reference/forma-toc.md`)

## Karar

1. **İstemcide, piksel düzeyinde:** iki PDF sayfası pdf.js ile aynı ölçekte ayrı tuvallere çizilir
   ve tarayıcının birleştirme modlarıyla renklenir: sayfa gri tonlanır, `lighten` ile katman rengine
   (A mavi, B kırmızı) boyanır, iki katman `multiply` ile birleşir. Ortak çizgiler koyu, yalnızca A'da
   olan mavi, yalnızca B'de olan kırmızı görünür (Forma ile aynı renkler). GPU'da çalışır;
   sunucuda işlem ve yeni türev yoktur. Vektör düzeyinde fark (hangi nesne değişti) yapılmaz.
2. **Hizalama:** B sürüklenerek kaydırılır; kaydırma sayfa noktası olarak tutulur (yakınlaştırmadan
   bağımsız). Sayfalar sol üst köşeden hizalanır; ölçek farkı düzeltilmez.
3. **Görünümler:** üst üste (varsayılan) ve yan yana (ortak yakınlaştırma/kaydırma). Katmanlar ayrı
   gizlenebilir, renkler kapatılabilir.
4. **Erişim:** iki belge de kişinin görebildiği PDF olmalı; baytlar mevcut `view-url` ile alınır
   (her biri `version.view` denetim kaydı yazar). Yeni `GET /versions/:id` yalnızca belge/sürüm bilgisi
   verir. B varsayılan olarak bir önceki sürümdür; başka sürüm, sayfa ya da projedeki başka PDF seçilir.
   Seçim adreste (`?b=&pa=&pb=`) durur, paylaşılabilir.

## Sonuçlar

- DWG karşılaştırması 2.8'in 2B çıktısı üzerinde aynı motorla yapılır.
- 3B model karşılaştırma (eklenen/silinen/değişen eleman) ayrı iştir; Faz 2'nin açık kısımlarıyla
  en sona bırakıldı (kullanıcı kararı 2026-12-03).
