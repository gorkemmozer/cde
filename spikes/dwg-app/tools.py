"""DWG deneme uygulaması: dönüştürücü bulma, DWG → DXF, DXF bilgisi, layout → PDF, PDF karşılaştırma.

Deneme kodudur (spikes/): workspace, lint ve CI dışında. Karar ADR 0026'ya yazılır.
"""
from __future__ import annotations

import glob
import logging
import os
import platform
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

import ezdxf
from ezdxf.addons.drawing import Frontend, RenderContext, layout, pymupdf
from ezdxf.addons.drawing.config import (
    BackgroundPolicy,
    ColorPolicy,
    Configuration,
    HatchPolicy,
    LineweightPolicy,
)
from ezdxf.fonts import fonts

HERE = Path(__file__).resolve().parent
SYSTEM = platform.system()  # Windows, Darwin, Linux


# --- Dönüştürücüler ve destek dizinleri -------------------------------------------------------


def _first(patterns: list[str]) -> str | None:
    for p in patterns:
        hits = sorted(glob.glob(p), reverse=True)  # en yeni sürüm önce
        if hits:
            return hits[0]
    return None


def find_oda() -> str | None:
    if os.environ.get("ODA_CONVERTER"):
        return os.environ["ODA_CONVERTER"]
    if SYSTEM == "Windows":
        return _first(
            [
                r"C:\Program Files\ODA\ODAFileConverter*\ODAFileConverter.exe",
                r"C:\Program Files (x86)\ODA\ODAFileConverter*\ODAFileConverter.exe",
            ]
        )
    if SYSTEM == "Darwin":
        return _first(["/Applications/ODAFileConverter*.app/Contents/MacOS/ODAFileConverter"])
    return shutil.which("ODAFileConverter") or _first(
        ["/usr/bin/ODAFileConverter_*/ODAFileConverter", "/opt/ODAFileConverter*/ODAFileConverter"]
    )


def find_libredwg() -> str | None:
    return os.environ.get("LIBREDWG_DWG2DXF") or shutil.which("dwg2dxf")


def support_dirs() -> dict[str, list[str]]:
    """SHX yazı tipleri ve çizim stili (CTB) dizinleri: AutoCAD kuruluysa onunkiler + ortam + yerel."""
    fonts_: list[str] = []
    styles: list[str] = []
    if SYSTEM == "Windows":
        fonts_ += glob.glob(r"C:\Program Files\Autodesk\AutoCAD*\Fonts")
        appdata = os.environ.get("APPDATA", "")
        if appdata:
            styles += glob.glob(os.path.join(appdata, "Autodesk", "*", "*", "*", "Plotters", "Plot Styles"))
    elif SYSTEM == "Darwin":
        fonts_ += glob.glob("/Applications/Autodesk/AutoCAD*/AutoCAD*.app/Contents/Resources/Fonts")
    for key, target in (("CDE_FONT_DIRS", fonts_), ("CDE_PLOT_STYLE_DIRS", styles)):
        target += [d for d in os.environ.get(key, "").split(os.pathsep) if d]
    for local, target in ((HERE / "fonts", fonts_), (HERE / "plot-styles", styles)):
        if local.is_dir():
            target.append(str(local))
    return {"fonts": [d for d in fonts_ if os.path.isdir(d)], "plotStyles": [d for d in styles if os.path.isdir(d)]}


_fonts_ready = False


def setup_support() -> dict[str, list[str]]:
    global _fonts_ready
    dirs = support_dirs()
    ezdxf.options.support_dirs = dirs["fonts"] + dirs["plotStyles"]
    if not _fonts_ready:
        # Sistem yazı tipleri (varsayılan önbellek) + ek dizinler (SHX ve eşdeğer TTF'ler)
        if dirs["fonts"]:
            fonts.font_manager.build(dirs["fonts"], support_dirs=False)
        _fonts_ready = True
    return dirs


def environment() -> dict:
    return {
        "system": f"{platform.system()} {platform.release()}",
        "machine": platform.machine(),
        "cpu": platform.processor() or platform.machine(),
        "cpus": os.cpu_count(),
        "python": platform.python_version(),
        "ezdxf": ezdxf.__version__,
        "oda": find_oda(),
        "libredwg": find_libredwg(),
        **support_dirs(),
    }


# --- DWG → DXF ---------------------------------------------------------------------------------


class ConvertError(Exception):
    pass


def dwg_to_dxf(src: Path, dst_dir: Path, converter: str) -> tuple[Path, float, str]:
    """DWG'yi DXF'e çevirir; (dxf yolu, saniye, günlük) döner."""
    t = time.time()
    if converter == "libredwg":
        exe = find_libredwg()
        if not exe:
            raise ConvertError("LibreDWG (dwg2dxf) bulunamadı")
        out = dst_dir / (src.stem + ".dxf")
        p = subprocess.run([exe, "-y", "-o", str(out), str(src)], capture_output=True, text=True, timeout=1800)
        log = (p.stdout + p.stderr)[-4000:]
        if not out.exists():
            raise ConvertError(f"LibreDWG çıktı üretmedi (kod {p.returncode}): {log[-500:]}")
        return out, time.time() - t, log

    exe = find_oda()
    if not exe:
        raise ConvertError("ODA File Converter bulunamadı (ODA_CONVERTER ortam değişkeniyle de verilebilir)")
    # ODA klasör ister: dosya tek başına geçici bir klasöre kopyalanır
    with tempfile.TemporaryDirectory() as tin:
        shutil.copy2(src, Path(tin) / src.name)
        args = [exe, tin, str(dst_dir), "ACAD2018", "DXF", "0", "1", "*.DWG"]
        env = dict(os.environ)
        if SYSTEM == "Linux" and not env.get("DISPLAY"):
            if not shutil.which("xvfb-run"):
                raise ConvertError("Linux'ta ekran yok: xvfb-run kurun (ODA bir Qt uygulamasıdır)")
            args = ["xvfb-run", "-a", *args]
            env["QT_QPA_PLATFORM"] = "xcb"
        p = subprocess.run(args, capture_output=True, text=True, timeout=1800, env=env)
    log = (p.stdout + p.stderr)[-4000:]
    out = dst_dir / (src.stem + ".dxf")
    if not out.exists():
        hits = list(dst_dir.glob("*.dxf"))
        if not hits:
            raise ConvertError(f"ODA çıktı üretmedi (kod {p.returncode}): {log[-500:]}")
        out = hits[0]
    return out, time.time() - t, log


# --- DXF bilgisi -------------------------------------------------------------------------------


def _fix_viewports(doc) -> None:
    # ODA bakış yönünü birim olmayan vektörle yazıyor (1. tur bulgusu): ezdxf üstten görünümü tanısın
    for lay in doc.layouts:
        for vp in lay.query("VIEWPORT"):
            v = vp.dxf.view_direction_vector
            if v.x == 0 and v.y == 0 and v.z > 0 and v.z != 1:
                vp.dxf.view_direction_vector = (0, 0, 1)


def read_dxf(path: Path):
    t = time.time()
    doc = ezdxf.readfile(str(path))
    _fix_viewports(doc)
    return doc, time.time() - t


def layout_info(doc) -> list[dict]:
    out = []
    for lay in doc.layouts:
        if lay.is_modelspace:
            continue
        vps = [vp for vp in lay.query("VIEWPORT") if vp.dxf.status != 1 and vp.dxf.height > 0]
        scale = None
        if vps:
            # Paftanın en büyük viewport'u: model birimi / kâğıt birimi
            main = max(vps, key=lambda v: v.dxf.width * v.dxf.height)
            if main.dxf.view_height:
                scale = round(main.dxf.view_height / main.dxf.height, 4)
        w, h = lay.dxf.paper_width, lay.dxf.paper_height
        out.append(
            {
                "name": lay.name,
                "paper": [round(w, 1), round(h, 1)] if w and h else None,
                "viewports": len(vps),
                "scale": scale,
                "entities": len(lay),
                "plotStyle": lay.get_plot_style_filename() or None,
            }
        )
    return out


def doc_info(doc) -> dict:
    msp = doc.modelspace()
    xrefs = [b.name for b in doc.blocks if b.block_record.is_xref] if hasattr(doc.blocks, "__iter__") else []
    return {
        "version": doc.acad_release,
        "units": doc.header.get("$INSUNITS", 0),
        "modelEntities": len(msp),
        "layers": len(doc.layers),
        "xrefs": xrefs,
        "textStyles": sorted({(s.dxf.font or s.dxf.name) for s in doc.styles}),
        "layouts": layout_info(doc),
    }


# --- Layout → PDF ------------------------------------------------------------------------------


class _Collect(logging.Handler):
    def __init__(self):
        super().__init__(logging.WARNING)
        self.items: list[str] = []

    def emit(self, record):
        msg = record.getMessage()
        if msg not in self.items and len(self.items) < 50:
            self.items.append(msg)


def render_layout(doc, name: str, dst: Path, ctb: str = "", paper: tuple[float, float] | None = None) -> dict:
    """Layout'u vektör PDF'e çizer. `paper` (mm) verilirse çizim o kâğıda sığdırılır: AutoCAD'de başka
    kâğıda "sığdır" ile alınmış çıktıyla karşılaştırmak için (çizgi kalınlıkları mm olduğundan)."""
    lay = doc.paperspace(name)
    cfg = Configuration(
        background_policy=BackgroundPolicy.WHITE,
        color_policy=ColorPolicy.COLOR,
        hatch_policy=HatchPolicy.NORMAL,
        lineweight_policy=LineweightPolicy.ABSOLUTE,
        min_hatch_line_distance=0.5,  # milyonlarca tarama çizgisine karşı (1. tur)
        hatching_timeout=5.0,
    )
    warn = _Collect()
    logging.getLogger("ezdxf").addHandler(warn)
    t = time.time()
    try:
        ctx = RenderContext(doc)
        ctx.set_current_layout(lay, ctb=ctb)
        backend = pymupdf.PyMuPdfBackend()
        Frontend(ctx, backend, config=cfg).draw_layout(lay, finalize=True)
        if paper:
            page = layout.Page(paper[0], paper[1], layout.Units.mm)
            settings = layout.Settings(fit_page=True)
        else:
            page = layout.Page.from_dxf_layout(lay)
            settings = layout.Settings(fit_page=False)
        data = backend.get_pdf_bytes(page, settings=settings)
    finally:
        logging.getLogger("ezdxf").removeHandler(warn)
    dst.write_bytes(data)
    return {
        "seconds": round(time.time() - t, 1),
        "mb": round(len(data) / 1e6, 2),
        "page": [round(page.width, 1), round(page.height, 1), str(page.units.name)],
        "warnings": warn.items,
    }
