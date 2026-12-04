"""DWG spike (2. tur): bir layout'u ezdxf + PyMuPDF ile PDF'e çizer (AutoCAD çıktısıyla karşılaştırma).

Kullanım: python -I render_pdf.py <girdi.dxf> <çıktı.pdf> <layout> <yazı tipi dizini> [genişlik_mm yükseklik_mm]
Yazı tipi dizininde DWG'nin istediği dosya adlarıyla (arial.ttf …) metrik eşdeğerleri bulunur.
"""
import sys, time
import ezdxf
from ezdxf.addons.drawing import Frontend, RenderContext, layout, pymupdf
from ezdxf.addons.drawing.config import Configuration, BackgroundPolicy, ColorPolicy, HatchPolicy, LineweightPolicy
from ezdxf.fonts import fonts

src, dst, name, font_dir, *paper = sys.argv[1:]
ezdxf.options.support_dirs = [font_dir]
# Yalnızca bu dizindeki yazı tipleri: DWG'deki dosya adları (arial.ttf …) birebir bulunur
fonts.font_manager.clear()
fonts.font_manager.build([font_dir], support_dirs=False)

t = time.time()
doc = ezdxf.readfile(src)
print(f"okuma {time.time()-t:.1f} sn")
cfg = Configuration(
    background_policy=BackgroundPolicy.WHITE,
    color_policy=ColorPolicy.COLOR,
    hatch_policy=HatchPolicy.NORMAL,
    lineweight_policy=LineweightPolicy.ABSOLUTE,
    min_hatch_line_distance=0.5,
    hatching_timeout=5.0,
)
# ODA birim olmayan bakış yönü (1. tur bulgusu)
for lay in doc.layouts:
    for vp in lay.query("VIEWPORT"):
        v = vp.dxf.view_direction_vector
        if v.x == 0 and v.y == 0 and v.z > 0 and v.z != 1:
            vp.dxf.view_direction_vector = (0, 0, 1)

t = time.time()
lay = doc.paperspace(name)
backend = pymupdf.PyMuPdfBackend()
Frontend(RenderContext(doc), backend, config=cfg).draw_layout(lay, finalize=True)
# Sayfa boyutu layout'un çizim ayarından (AutoCAD çıktısıyla aynı kâğıt)
# Kâğıt verilirse çizim ona sığdırılır (AutoCAD'de farklı kâğıda "sığdır" ile alınan çıktı gibi);
# çizgi kalınlıkları mm olduğu için karşılaştırmada kâğıt boyutu aynı olmalı
if paper:
    page = layout.Page(float(paper[0]), float(paper[1]), layout.Units.mm)
    settings = layout.Settings(fit_page=True)
else:
    page = layout.Page.from_dxf_layout(lay)
    settings = layout.Settings(fit_page=False)
data = backend.get_pdf_bytes(page, settings=settings)
open(dst, "wb").write(data)
print(f"{name}: {time.time()-t:.1f} sn, sayfa {page.width}x{page.height} {page.units}, {len(data)/1e6:.1f} MB")
