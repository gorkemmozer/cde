"""DWG spike (2. tur): bizim çıktımızı AutoCAD PDF çıktısıyla piksel düzeyinde karşılaştırır.

Kullanım: python -I compare_pdf.py <referans.pdf> <bizim.pdf> <çıktı dizini> [genişlik px]

1. İki PDF'in ilk sayfası resme çevrilir; referans dikeyse döndürülür.
2. Her biri pafta çerçevesine kırpılır: satır/sütunlarda mürekkep kapsamı en yüksek değerin %40'ını
   geçen ilk ve son çizgiler (çerçeve dışına taşan tek bir çizgi kutuyu büyütmesin).
3. Aynı boyuta getirilip mürekkep (koyu ya da renkli) pikselleri ikili maskeye çevrilir.
4. Tolerans: bir maskedeki piksel, ötekinin `tol` piksel yakınında mürekkep varsa eşleşmiş sayılır
   (kesinlik = bizimkilerin referansta karşılığı, duyarlılık = referansın bizde karşılığı, F1).
5. Fark resmi: yalnız referansta olan kırmızı, yalnız bizde olan mavi, ortak siyah.
"""
import sys, pathlib
import fitz
import numpy as np
from PIL import Image, ImageFilter

ref_pdf, our_pdf, outdir, *rest = sys.argv[1:]
width = int(rest[0]) if rest else 3000
out = pathlib.Path(outdir)
out.mkdir(parents=True, exist_ok=True)


def raster(path: str, target_w: int) -> Image.Image:
    page = fitz.open(path)[0]
    long_side = max(page.rect.width, page.rect.height)
    zoom = target_w / long_side * 1.15
    pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    return img if img.width >= img.height else img.rotate(90, expand=True)


def ink(img: Image.Image) -> np.ndarray:
    a = np.asarray(img).astype(np.int16)
    # İnce çizgiler kenar yumuşatmayla açık griye döner: eşik geniş
    dark = a.min(axis=2) < 225
    colored = (a.max(axis=2) - a.min(axis=2)) > 60
    return dark | colored


def frame_box(mask: np.ndarray):
    rows = mask.sum(axis=1)
    cols = mask.sum(axis=0)
    r = np.where(rows > rows.max() * 0.4)[0]
    c = np.where(cols > cols.max() * 0.4)[0]
    return int(c[0]), int(r[0]), int(c[-1]) + 1, int(r[-1]) + 1


def crop_to_frame(img: Image.Image, size=None):
    box = frame_box(ink(img))
    cropped = img.crop(box)
    return cropped.resize(size, Image.LANCZOS) if size else cropped


ref = crop_to_frame(raster(ref_pdf, width))
ref = ref.resize((width, round(width * ref.height / ref.width)), Image.LANCZOS)
ours = crop_to_frame(raster(our_pdf, width), ref.size)
ref.save(out / "ref.png")
ours.save(out / "ours.png")

R = ink(ref)
O = ink(ours)


def axis_fit(r: np.ndarray, o: np.ndarray):
    """Bir eksendeki mürekkep profilleri için o(a·i + b) ≈ r(i) olacak ölçek a ve öteleme b
    (çerçeve kırpması ve kâğıda sığdırma farkı); ilinti en yüksek olan seçilir."""
    n = len(r)
    idx = np.arange(n)
    r = (r - r.mean()) / (r.std() + 1e-9)
    best = (1.0, 0.0, -1e9)
    for a in np.arange(0.98, 1.02001, 0.0005):
        for b in range(-30, 31):
            src = a * idx + b
            ok = (src >= 0) & (src < n - 1)
            v = np.interp(src[ok], idx, o)
            v = (v - v.mean()) / (v.std() + 1e-9)
            score = float((r[ok] * v).mean())
            if score > best[2]:
                best = (float(a), float(b), score)
    return best[:2]


ax, bx = axis_fit(R.sum(axis=0).astype(float), O.sum(axis=0).astype(float))
ay, by = axis_fit(R.sum(axis=1).astype(float), O.sum(axis=1).astype(float))
# Hedef piksel (x, y) → kaynak (ax·x + bx, ay·y + by)
ours = ours.transform(ours.size, Image.AFFINE, (ax, 0, bx, 0, ay, by), resample=Image.BILINEAR, fillcolor="white")
O = ink(ours)
print(f"hizalama: x {ax:.4f}·x{bx:+.0f}, y {ay:.4f}·y{by:+.0f}")
for tol in (1, 2, 4):
    size = tol * 2 + 1
    Rd = np.asarray(Image.fromarray(R).filter(ImageFilter.MaxFilter(size))).astype(bool)
    Od = np.asarray(Image.fromarray(O).filter(ImageFilter.MaxFilter(size))).astype(bool)
    precision = (O & Rd).sum() / max(O.sum(), 1)
    recall = (R & Od).sum() / max(R.sum(), 1)
    f1 = 2 * precision * recall / max(precision + recall, 1e-9)
    print(f"tol {tol}px: kesinlik {precision:.3f} duyarlılık {recall:.3f} F1 {f1:.3f}")

diff = np.full((*R.shape, 3), 255, np.uint8)
diff[R & ~O] = (220, 30, 30)
diff[O & ~R] = (30, 90, 220)
diff[R & O] = (0, 0, 0)
Image.fromarray(diff).save(out / "diff.png")
print("boyut", ref.size, "mürekkep ref", int(R.sum()), "bizim", int(O.sum()))
