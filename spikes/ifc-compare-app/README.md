# IFC karşılaştırma deneme uygulaması (kendi makinenizde)

Bir modelin iki sürümünü (ör. R00 ve R01 IFC'leri) karşılaştırıp eklenen, silinen ve değişen
öğeleri 3B'de renkli gösterir. Amaç, ürüne "3B karşılaştırma" eklemeden önce yöntemi **gerçek
dışa aktarımlarınızla** denemek. Ürüne dahil değildir (`spikes/`: workspace, lint ve CI dışında).
Karar verilince ürüne ayrı bir dilim olarak entegre edilir (worker'da web-ifc ile; bu kod kopyalanmaz).

Her şey sizin makinenizde çalışır: dosyalar `work/` klasöründe kalır, sunucu yalnızca
`127.0.0.1:8766`'yı dinler. Dışarıya giden tek istek three.js'in CDN'den (jsDelivr) indirilmesidir.

## Kurulum ve çalıştırma

1. **Python 3.11–3.13** (Windows: python.org kurulumunda "Add python.exe to PATH" işaretli).
2. Windows: `baslat.bat`'a çift tıklayın. macOS / Linux: `./baslat.sh`.

İlk çalıştırma Python paketlerini (ifcopenshell, numpy) kurar. Tarayıcıda http://127.0.0.1:8766
açılır.

## Nasıl çalışır

1. İki modelin öğeleri okunur; her öğenin geometrisi üçgenlenir ve bir **geometri imzası** çıkarılır
   (sınır kutusu, yüzey alanı, hacim; tolerans 1 mm ve %0,1).
2. Öğeler **GlobalId (GUID)** ile eşlenir:
   - **Eklenen** (yeşil): yalnız yeni sürümde.
   - **Silinen** (kırmızı): yalnız eski sürümde. Eski geometrisiyle gösterilir.
   - **Değişen** (turuncu): geometrisi ya da bilgisi değişmiş. Bilgi; ad, tip, kat, malzeme ve özellik
     kümeleridir. Geometrisi değişenin eski hali kırmızı tel çerçeveyle gösterilir.
   - **Aynı** (gri, saydam).
3. **GUID'i değişmiş** (mavi): eski sürümde silinmiş, yenide eklenmiş görünen ama aynı sınıf ve aynı
   geometrideki öğeler. Dışa aktarımın GUID'leri koruyup korumadığını gösterir. GUID korunmuyorsa
   GUID'e dayalı karşılaştırma (ve BCF bağlantıları) güvenilmez olur. Kararın en önemli sorusu budur.

## Ne denenecek

1. "Eski sürüm" ve "Yeni sürüm" IFC'lerini seçip "Karşılaştır". Günlükte süreler görünür.
2. Renklere bakın; listeden ya da modelde tıklayarak öğe seçin. Sağda değişen bilgiler (eski → yeni)
   görünür.
3. Bildiğiniz değişiklikleri kontrol edin: taşınan bir duvar, silinen bir kolon, değişen bir özellik.
   **Değişmediği halde "değişen" görünen** öğeler (gürültü) özellikle önemli.
4. Sağdaki soruları yanıtlayıp değerlendirmeyi seçin, fark ettiklerinizi yazın.
5. Sağ üstteki **"Sonuç özetini kopyala"** ile özeti sohbete yapıştırın. IFC'leri paylaşmanız
   gerekmez.

## Hangi dosyalar

- Aynı Revit (ya da Tekla, ArchiCAD…) modelinin **iki gerçek revizyonundan** alınmış IFC'ler, aynı
  dışa aktarma ayarlarıyla. İçinde neyin değiştiğini bildiğiniz bir çift en değerlisidir.
- Aynı modeli **hiç değiştirmeden iki kez** dışa aktarın ve karşılaştırın: sonuç "hepsi aynı" olmalı.
  Bu, GUID kararlılığını ve gürültüyü doğrudan ölçer.
- Kullandığınız en büyük model (süre ve bellek için).

## Karar soruları

1. Dışa aktarımlarınız GUID'leri koruyor mu? (GUID'i değişmiş sayısı ≈ 0 olmalı)
2. Değişiklikler doğru ve gürültüsüz mü?
3. Süre (iki modelin geometrisi) sunucuda arka planda yapılabilecek düzeyde mi?
4. Gösterim (renkler, eski hal, liste, öğe bilgisi) gözden geçirme için yeterli mi; ürüne ne eklenmeli?

## Sınamak için yapay sürüm

`make_revision.py`, bir IFC'den denetimli değişikliklerle (silme, +200 mm taşıma, özellik ve ad
değişikliği, GUID yenileme, kopya) ikinci sürüm üretir ve neyi değiştirdiğini yazar:

```
.venv\Scripts\python make_revision.py eski.ifc yeni.ifc     (Windows)
.venv/bin/python make_revision.py eski.ifc yeni.ifc         (macOS / Linux)
```

## Dosyalar

- `server.py` – yerel HTTP sunucusu, arka plan işi ve günlük (sonuçlar `work/runs/<kimlik>/`)
- `diff.py` – okuma, geometri imzası, GUID ve yedek eşleme, bilgi farkları, görüntüleyici verisi
- `static/` – arayüz (three.js 0.187.0, ürünle aynı sürüm)
