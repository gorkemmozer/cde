"""Bizim PDF'i AutoCAD PDF çıktısıyla piksel düzeyinde karşılaştırır (2. tur `compare_pdf.py`'nin işlevi).

1. İki PDF'in ilk sayfası resme çevrilir; dikey olan döndürülür.
2. Her biri pafta çerçevesine kırpılır (mürekkep kapsamı en yükseğin %40'ını geçen ilk/son çizgi).
3. Eksen başına ölçek + öteleme mürekkep profillerinden bulunur (kâğıda sığdırma farkı).
4. Tolerans içinde eşleşen mürekkep: kesinlik, duyarlılık, F1. Fark resmi: yalnız referansta kırmızı,
   yalnız bizde mavi, ortak siyah.
"""
from __future__ import annotations

from pathlib import Path

import fitz
import numpy as np
from PIL import Image, ImageFilter


def _raster(path: Path, target_w: int) -> tuple[Image.Image, float]:
    page = fitz.open(str(path))[0]
    long_side = max(page.rect.width, page.rect.height)
    zoom = target_w / long_side * 1.15
    pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    px_per_mm = zoom * 72 / 25.4
    return (img if img.width >= img.height else img.rotate(90, expand=True)), px_per_mm


def _ink(img: Image.Image) -> np.ndarray:
    a = np.asarray(img).astype(np.int16)
    dark = a.min(axis=2) < 225  # ince çizgiler kenar yumuşatmayla açık gri olur
    colored = (a.max(axis=2) - a.min(axis=2)) > 60
    return dark | colored


def _frame_box(mask: np.ndarray):
    rows, cols = mask.sum(axis=1), mask.sum(axis=0)
    r = np.where(rows > rows.max() * 0.4)[0]
    c = np.where(cols > cols.max() * 0.4)[0]
    return int(c[0]), int(r[0]), int(c[-1]) + 1, int(r[-1]) + 1


def _axis_fit(r: np.ndarray, o: np.ndarray) -> tuple[float, float]:
    n = len(r)
    idx = np.arange(n)
    r = (r - r.mean()) / (r.std() + 1e-9)
    best = (1.0, 0.0, -1e9)
    for a in np.arange(0.95, 1.05001, 0.0005):
        for b in range(-60, 61):
            src = a * idx + b
            ok = (src >= 0) & (src < n - 1)
            v = np.interp(src[ok], idx, o)
            v = (v - v.mean()) / (v.std() + 1e-9)
            score = float((r[ok] * v).mean())
            if score > best[2]:
                best = (float(a), float(b), score)
    return best[0], best[1]


def compare(ref_pdf: Path, our_pdf: Path, out_dir: Path, width: int = 3000) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    ref_img, _ = _raster(ref_pdf, width)
    our_img, our_px_mm = _raster(our_pdf, width)
    rb = _frame_box(_ink(ref_img))
    ob = _frame_box(_ink(our_img))
    ref = ref_img.crop(rb)
    ref = ref.resize((width, round(width * ref.height / ref.width)), Image.LANCZOS)
    ours = our_img.crop(ob).resize(ref.size, Image.LANCZOS)
    # Bir pikselin kâğıttaki karşılığı (bizim PDF mm cinsinden)
    mm_per_px = (ob[2] - ob[0]) / our_px_mm / width

    R = _ink(ref)
    O = _ink(ours)
    ax, bx = _axis_fit(R.sum(axis=0).astype(float), O.sum(axis=0).astype(float))
    ay, by = _axis_fit(R.sum(axis=1).astype(float), O.sum(axis=1).astype(float))
    ours = ours.transform(ours.size, Image.AFFINE, (ax, 0, bx, 0, ay, by), resample=Image.BILINEAR, fillcolor="white")
    O = _ink(ours)

    scores = []
    for tol in (1, 2, 4):
        size = tol * 2 + 1
        Rd = np.asarray(Image.fromarray(R).filter(ImageFilter.MaxFilter(size))).astype(bool)
        Od = np.asarray(Image.fromarray(O).filter(ImageFilter.MaxFilter(size))).astype(bool)
        precision = (O & Rd).sum() / max(O.sum(), 1)
        recall = (R & Od).sum() / max(R.sum(), 1)
        f1 = 2 * precision * recall / max(precision + recall, 1e-9)
        scores.append(
            {
                "tolPx": tol,
                "tolMm": round(tol * mm_per_px, 2),
                "precision": round(float(precision), 3),
                "recall": round(float(recall), 3),
                "f1": round(float(f1), 3),
            }
        )

    diff = np.full((*R.shape, 3), 255, np.uint8)
    diff[R & ~O] = (220, 30, 30)
    diff[O & ~R] = (30, 90, 220)
    diff[R & O] = (0, 0, 0)
    Image.fromarray(diff).save(out_dir / "diff.png")
    return {
        "scores": scores,
        "align": {"x": [round(ax, 4), round(bx, 1)], "y": [round(ay, 4), round(by, 1)]},
        "mmPerPx": round(mm_per_px, 3),
        "size": list(ref.size),
    }
