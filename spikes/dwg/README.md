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
