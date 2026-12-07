# DWG deneme uygulaması (kendi makinenizde)

ADR 0026'daki yolu (DWG → DXF → vektör PDF → ürünün PDF görüntüleyicisi) **gerçek dosyalarınızla**
denemek içindir. Ürüne dahil değildir (`spikes/`: workspace, lint ve CI dışında). Karar verilince
ürüne ayrı bir dilim olarak entegre edilir; bu kod kopyalanmaz.

Her şey sizin makinenizde çalışır: dosyalar `work/` klasöründe kalır, sunucu yalnızca
`127.0.0.1`'i dinler. Dışarıya giden tek istek, yerel kopya yoksa pdf.js'in CDN'den (jsDelivr)
indirilmesidir.

## Kurulum

1. **Python 3.11–3.14** (Windows: python.org kurulumunda "Add python.exe to PATH" işaretli).
2. **ODA File Converter** (ücretsiz, kayıt ister): https://www.opendesign.com/guestfiles/oda_file_converter
   - Windows varsayılan yeri (`C:\Program Files\ODA\ODAFileConverter …`) kendiliğinden bulunur.
   - Başka yerdeyse: `ODA_CONVERTER` ortam değişkenine `ODAFileConverter.exe`'nin tam yolunu yazın.
3. **LibreDWG** (ODA'ya açık kaynak alternatif, GPLv3; 2026-12-07 denemesinde örnek paftada ODA ile
   aynı uyum):
   - Windows: https://github.com/LibreDWG/libredwg/releases/tag/0.15 sayfasından
     `libredwg-0.15-win64.zip`'i indirip **bu klasörün içinde `libredwg` adlı bir klasöre** açın
     (`spikes\dwg-app\libredwg\dwg2dxf.exe`). Kendiliğinden bulunur.
   - macOS / Linux: kaynaktan derleyin (`./configure --disable-bindings && make && make install`) ya da
     paket yöneticisi; `dwg2dxf` PATH'te olmalı.
   - Başka bir yerdeyse: `LIBREDWG_DWG2DXF` ortam değişkenine `dwg2dxf`'in tam yolunu yazın.
   - Üst satırda "LibreDWG ✓" görünmeli. Aynı DWG'yi iki dönüştürücüyle ayrı ayrı yükleyip
     karşılaştırın.
4. AutoCAD (LT) kuruluysa SHX yazı tipleri (`C:\Program Files\Autodesk\AutoCAD*\Fonts`) ve çizim
   stilleri (`%APPDATA%\Autodesk\…\Plotters\Plot Styles`) kendiliğinden kullanılır. Kurulu değilse
   SHX dosyalarını bu klasörde `fonts\`, CTB dosyalarını `plot-styles\` altına koyabilirsiniz.
   Sunucuda AutoCAD olmayacağı için **AutoCAD'li ve AutoCAD'siz** sonucu karşılaştırmak da
   değerlidir (ek dizinleri boşaltıp yeniden başlatın).

## Çalıştırma

- Windows: `baslat.bat`'a çift tıklayın.
- macOS / Linux: `./baslat.sh`

İlk çalıştırma Python paketlerini kurar (`.venv`). Tarayıcıda http://127.0.0.1:8765 açılır. Üst
satırda ODA/LibreDWG'nin bulunup bulunmadığı ve SHX/CTB dizin sayısı görünür.

## Ne denenecek

Her dosya için:

1. **Yükle:** Dönüştürücüyü seçip DWG'yi yükleyin. Dönüştürme süresi, DXF boyutu, sürüm, xref ve
   yazı tipleri sol panelde görünür. Dönüştürülemeyen dosya da bir sonuçtur.
2. **Çiz:** Paftanın (layout) yanındaki "Çiz". Bizim PDF, paftanın kendi kâğıt boyutunda çizilir.
   Ölçek alanı paftanın ana viewport'undan gelir. Büyük paftalar dakikalar sürebilir; süre önemli
   bir sonuçtur.
3. **Bak:** Tekerlekle yakınlaşın, sürükleyerek kaydırın. Şunlara dikkat edin: yazılar (Türkçe
   karakter, SHX), çizgi tipleri (kesikli/noktalı), çizgi kalınlıkları, taramalar, bloklar, xref'ler,
   antet.
4. **Ölç:** "Ölç" → iki nokta. Çizimdeki ölçü yazısının değerini "Beklenen"e yazın. Pafta başına 3–5
   ölçü yeterli: farklı yönlerde, kısa ve uzun.
5. **AutoCAD ile karşılaştır:** Aynı paftanın AutoCAD'den aldığınız PDF'ini yükleyin.
   - AutoCAD paftayı başka bir kâğıda sığdırdıysa (ör. A4 pafta, A0 çıktı): önce "AutoCAD kâğıdına
     göre yeniden çiz", sonra "Karşılaştır". Çizgi kalınlıkları mm olduğu için kâğıt aynı olmalı.
   - Sığdırılmış çizimde ölçek bozulur: bir ölçüye beklenen değeri yazıp "Kalibre et"e basın.
   - Fark sekmesi: kırmızı yalnız AutoCAD'de, mavi yalnız bizde, siyah ortak.
6. **Değerlendir:** "İyi / Kabul edilebilir / Yetersiz" seçin, fark ettiklerinizi yazın.

Bitince sağ üstteki **"Sonuç özetini kopyala"** ile özeti sohbete yapıştırın. Ekran görüntüsü de
ekleyebilirsiniz; DWG'leri paylaşmanız gerekmez.

## Hangi dosyalar

Karar için en az 3–4 farklı tür:

- Xref'li bir pafta (xref dosyaları aynı klasörde değilse dönüştürmede eksik kalır; bu da bir sonuç)
- SHX yazı tipi ağırlıklı (eski/yerel projelerden) bir dosya
- Çok paftalı (birden çok layout) bir dosya ve kullandığınız en büyük (50 MB+) dosya
- 2. turdaki HSP örneğinin "ceiling RCP", "MB_P", "L-P" layout'ları (AutoCAD PDF'leriyle)

## LibreDWG notu

LibreDWG 0.15 DXF çıktısında paftanın genel kâğıt görünümü ile içerik viewport'unun kimliğini ters
yazıyor; düzeltilmezse viewport'un içi (plan) hiç çizilmiyor. Uygulama genel görünümü (kâğıdı 1:1
gösteren viewport) tanıyıp kimlikleri düzeltir (`tools.py` `_fix_viewports`). Başka bir dosyada
viewport içi boş çıkarsa bu bir sonuçtur, not edin.

## Karar soruları (ADR 0026)

1. Görünüm, paftaları uygulama içinde **gözden geçirmeye** (işaretleme, Issue) yetiyor mu?
2. Ölçüler ±1 mm (kâğıt) içinde mi?
3. Dönüştürme + çizim süresi, sunucuda arka planda yapılabilecek düzeyde mi?
4. ODA mı LibreDWG mi? ODA'nın kurum içi sunucuda kullanımı için lisans teyidi gerekir; LibreDWG
   GPLv3'tür ve ayrı bir işlem olarak çalıştırılır.

## Dosyalar

- `server.py` – yerel HTTP sunucusu ve uç noktalar (sonuçlar `work/<kimlik>/result.json`)
- `tools.py` – dönüştürücü bulma, DWG → DXF, DXF bilgisi, layout → PDF (ezdxf + PyMuPDF)
- `compare.py` – AutoCAD PDF'iyle piksel karşılaştırma (çerçeve kırpma, eksen başına hizalama, F1)
- `static/` – arayüz (pdf.js 6.5.438, ürünle aynı sürüm)
