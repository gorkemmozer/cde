"""DWG spike: DXF layout'larını ezdxf drawing eklentisiyle SVG'ye çizer (görsel kalite karşılaştırması için)."""
import sys, time, pathlib
import ezdxf
from ezdxf.addons.drawing import Frontend, RenderContext, layout, svg
from ezdxf.addons.drawing.config import Configuration, BackgroundPolicy, ColorPolicy, HatchPolicy

src, outdir, *names = sys.argv[1:]
doc = ezdxf.readfile(src)
out = pathlib.Path(outdir)
out.mkdir(parents=True, exist_ok=True)
# Desenli taramalar ölçeği küçükse milyonlarca çizgiye açılıp belleği tüketiyor (AutoCAD de
# HPMAXLINES üstünü çizmez) → spike'ta yaklaşık dolgu
cfg = Configuration(
    background_policy=BackgroundPolicy.WHITE,
    color_policy=ColorPolicy.COLOR,
    hatch_policy=HatchPolicy.NORMAL,
    min_hatch_line_distance=2.0,  # çizim birimi (mm): daha sık desen düz dolgu olur
    hatching_timeout=3.0,
)
# ODA bazı viewport'ların bakış yönünü birim olmayan vektörle yazıyor, ör. (0, 0, 7845).
# ezdxf "üstten görünüm" denetimini birim Z ile yaptığı için bunları çizmiyordu → normalleştir.
fixed = 0
for lay in doc.layouts:
    for vp in lay.query("VIEWPORT"):
        v = vp.dxf.view_direction_vector
        if v.x == 0 and v.y == 0 and v.z > 0 and v.z != 1:
            vp.dxf.view_direction_vector = (0, 0, 1)
            fixed += 1
print("normalleştirilen viewport", fixed)
for name in names:
    t = time.time()
    lay = doc.modelspace() if name == "Model" else doc.paperspace(name)
    backend = svg.SVGBackend()
    Frontend(RenderContext(doc), backend, config=cfg).draw_layout(lay, finalize=True)
    page = layout.Page(0, 0, layout.Units.mm) if name == "Model" else layout.Page(0, 0)
    text = backend.get_string(page, settings=layout.Settings(fit_page=True))
    path = out / f"{name.replace(' ', '_').replace('.', '')}.svg"
    path.write_text(text)
    print(f"{name}: {time.time()-t:.1f} sn, {len(text)/1e6:.1f} MB")
