# DWG spike (dilim 2.1) – deneme kodu

Workspace, lint ve CI dışında. Karar ADR'ye yazılacak.

## Kurulum (bulut oturumu)

- ODA File Converter 27.10 (Linux, Qt6): `opendesign.com/guestfiles/get?filename=ODAFileConverter_QT6_lnxX64_11dll.deb`
  → `dpkg-deb -x` ile kurulmadan açılır; gereken paketler `libopengl0 libegl1 xvfb`.
- Başsız çalıştırma: `QT_QPA_PLATFORM=xcb xvfb-run -a ODAFileConverter <girdi> <çıktı> ACAD2018 DXF 0 1 "*.DWG"`
- Python: `ezdxf==1.4.2`, `pillow`; betikler `python -I` ile (adı standart modülle çakışmasın: `inspect.py` sorun çıkardı).

## Betikler

- `dxf_stats.py` – layout, katman, varlık türleri, xref, yazı tipleri
- `count_primitives.py` – bloklar açılınca model alanındaki öğe sayısı
- `layout_info.py`, `vp_debug.py`, `vp_freeze_raw.py` – viewport teşhisi
- `model_map.py` – model alanındaki üst düzey blokların yerleri
- `render_svg.py` – layout'u ezdxf drawing eklentisiyle SVG'ye çizer

## Ölçümler (561-CEN-ARC-DW-HV3-…-10100001.dwg, 20 MB, AC1032)

| Adım | Sonuç |
| --- | --- |
| DWG → DXF (ODA) | 14 sn, 382 MB DXF |
| DXF okuma (ezdxf) | 20 sn, 1,3 GB bellek |
| Model alanı, bloklar açık | 2,49 milyon öğe (1,87 M çizgi), 132 sn |
| Layout SVG (ezdxf) | viewport içeriğiyle 4–5 dk / pafta, 15 MB SVG |

## Bulgular

1. ODA viewport bakış yönünü birim olmayan vektörle yazıyor (0,0,7845); ezdxf "üstten görünüm"
   denetimi birim Z istediği için 38 viewport'u hiç çizmiyordu → normalleştirildi.
2. Küçük ölçekli desenli taramalar milyonlarca çizgiye açılıp belleği tüketiyor →
   `min_hatch_line_distance` ve `hatching_timeout` (AutoCAD'de HPMAXLINES benzeri).
3. MTEXT içindeki `\\U+0130` (İ) gibi kaçışlar çözülmeden görünüyor; antet yazıları üst üste
   biniyor (TrueType yazı tipleri sunucuda yok, yedek yazı tipi).
4. Viewport'a özel katman dondurma (341) bu dosyada yok. Xref yok. ACAD_PROXY_OBJECT'ler atlanıyor.
5. MB_P layout'unun ana viewport'unun baktığı model bölgesinde hiçbir varlık yok (AutoCAD
   referansıyla doğrulanacak).

## 2. tur (2026-12-04): AutoCAD PDF referansıyla ölçüm

Örnek: `samples/561-CEN-ARC-DW-HSP-…-10130001.dwg` (2 MB, AC1032, tek layout, 1:100 viewport, xref
yok, yazı tipleri Arial ailesi + `txt` SHX) ve kullanıcının AutoCAD LT 2026 ile aldığı PDF
(2384×4504 pt).

| Adım | Sonuç |
| --- | --- |
| DWG → DXF (ODA File Converter 27.10) | 7 sn, 14 MB |
| DXF okuma (ezdxf 1.4.2) | 2 sn, 155 MB |
| Layout → vektör PDF (ezdxf + PyMuPDF, `render_pdf.py`) | 57 sn |
| Piksel karşılaştırması (`compare_pdf.py`, 3000 px genişlik ≈ 0,53 mm/px) | F1 **0,89** (±0,5 mm), **0,91** (±1 mm), 0,93 (±2 mm) |

Yöntem: iki PDF resme çevrilir, pafta çerçevesine kırpılır, her eksende ölçek + öteleme mürekkep
profillerinden bulunur (kâğıda sığdırma farkı %1,15), mürekkep pikselleri toleransla eşleştirilir.
Yazı tipleri: Arial → Liberation Sans (metrik eşdeğer) dosya adıyla eşlenir (`fonts` dizini).

Kalan farklar: (1) çizgi kalınlıkları (AutoCAD'de kırmızı duvarlar daha kalın; çizim stili/CTB),
(2) bazı kesit çizgileri AutoCAD'de kesikli, bizde düz (ezdxf viewport ölçeğini desene uyguluyor;
sebep ayrıca incelenecek), (3) bir model çizgisi AutoCAD'de kısa, bizde viewport sonuna kadar
(XCLIP ya da viewport'a özel katman ayarı olabilir), (4) antetteki küçük haritada tarama farkları.
Türkçe `\U+` kaçışlı 32 metin bu sürümle doğru göründü.

Önemli: karşılaştırmada kâğıt boyutu aynı olmalı (çizgi kalınlıkları mm); layout'un kendi kâğıdı
A4, AutoCAD çıktısı 1589×841 mm'ye sığdırılmış.

LibreDWG (GPL-3) Ubuntu noble deposunda yok; kaynaktan derleme gerektiği için bu turda denenmedi.
