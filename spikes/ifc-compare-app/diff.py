"""İki IFC sürümünü karşılaştırır (deneme kodu; karar ADR'ye yazılır, ürüne web-ifc ile yeniden yazılır).

1. Her iki modelin ürünleri (IfcProduct, GlobalId'li, geometrisi olan) okunur; geometri dünya
   koordinatında üçgenlenir, öğe başına imza: sınır kutusu, yüzey alanı, hacim.
2. GlobalId ile eşleme: yalnız eskide → silinen, yalnız yenide → eklenen, ikisinde → geometri ve
   bilgi (öznitelik, tip, kat, özellik kümeleri) karşılaştırılır.
3. Yedek eşleme: silinen ve eklenenler arasında aynı sınıf + aynı geometri imzası olanlar "GUID
   değişmiş" sayılır (dışa aktarımda GUID'in korunup korunmadığını ölçmek için).
4. Görüntüleyici için yeni modelin tüm öğeleri, silinenler ve geometrisi değişenlerin eski hali tek
   ikili dosyaya (float32 köşe, uint32 üçgen) yazılır; koordinatlar ortak merkeze göre (float32
   hassasiyeti, büyük proje koordinatları).
"""
from __future__ import annotations

import multiprocessing
import time
from dataclasses import dataclass, field
from pathlib import Path

import ifcopenshell
import ifcopenshell.geom
import ifcopenshell.util.element as uel
import numpy as np

# Tolerans: kutu köşesi 1 mm, alan/hacim %0,1 (ihracattaki üçgenleme gürültüsü için)
BOX_TOL = 0.001
REL_TOL = 0.001
SKIP = ("IfcSpatialStructureElement", "IfcOpeningElement", "IfcVirtualElement", "IfcAnnotation", "IfcGrid")


@dataclass
class Elem:
    guid: str
    cls: str
    name: str | None
    info: dict
    verts: np.ndarray | None = None  # (n, 3) dünya, metre
    faces: np.ndarray | None = None  # (m, 3)
    sig: tuple | None = None  # (kutu min, kutu max, alan, hacim)
    extra: dict = field(default_factory=dict)


def _clean(v):
    if isinstance(v, float):
        return round(v, 6)
    if isinstance(v, (list, tuple)):
        return [_clean(x) for x in v]
    if isinstance(v, dict):
        return {k: _clean(x) for k, x in v.items() if k != "id"}
    return v


def element_info(e) -> dict:
    t = uel.get_type(e)
    c = uel.get_container(e)
    attrs = {
        "Name": e.Name,
        "ObjectType": getattr(e, "ObjectType", None),
        "Tag": getattr(e, "Tag", None),
        "PredefinedType": str(getattr(e, "PredefinedType", None) or "") or None,
        "Tip": t.Name if t else None,
        "Kat": c.Name if c else None,
    }
    mats = uel.get_materials(e)
    attrs["Malzeme"] = ", ".join(sorted(m.Name or "?" for m in mats)) if mats else None
    return {"attrs": attrs, "psets": _clean(uel.get_psets(e))}


def signature(verts: np.ndarray, faces: np.ndarray) -> tuple:
    a, b, c = verts[faces[:, 0]], verts[faces[:, 1]], verts[faces[:, 2]]
    cross = np.cross(b - a, c - a)
    area = float(np.linalg.norm(cross, axis=1).sum() / 2)
    vol = float(abs((a * np.cross(b, c)).sum()) / 6)
    # Kutu yalnızca üçgenlerin kullandığı köşelerden: ifcopenshell bazı boolean sonuçlarında
    # kullanılmayan, değeri okumadan okumaya değişen köşeler bırakıyor
    used = verts[np.unique(faces)]
    return (used.min(axis=0), used.max(axis=0), area, vol)


def same_geometry(s1: tuple, s2: tuple) -> bool:
    if s1 is None or s2 is None:
        return s1 is s2
    if np.abs(s1[0] - s2[0]).max() > BOX_TOL or np.abs(s1[1] - s2[1]).max() > BOX_TOL:
        return False
    for x, y in ((s1[2], s2[2]), (s1[3], s2[3])):
        if abs(x - y) > REL_TOL * max(abs(x), abs(y), 1e-9) and abs(x - y) > 1e-6:
            return False
    return True


def load(path: Path, log) -> tuple[dict[str, Elem], dict]:
    t0 = time.time()
    f = ifcopenshell.open(str(path))
    t_open = time.time() - t0
    elems: dict[str, Elem] = {}
    dup = 0
    for e in f.by_type("IfcProduct"):
        if any(e.is_a(s) for s in SKIP) or not getattr(e, "GlobalId", None):
            continue
        if e.GlobalId in elems:
            dup += 1
            continue
        elems[e.GlobalId] = Elem(e.GlobalId, e.is_a(), e.Name, element_info(e))
    t_info = time.time() - t0 - t_open
    log(f"{path.name}: açıldı {t_open:.1f} sn, {len(elems)} öğe bilgisi {t_info:.1f} sn")

    s = ifcopenshell.geom.settings()
    # Dünya koordinatı ayarı (use-world-coords) ifcopenshell 0.9'da kararsız: aynı dosyanın iki
    # okunuşunda paylaşılan geometrili bazı öğeler başka yerde çıkıyor (tek iş parçacığında da).
    # Yerel koordinat + öğenin dönüşüm matrisi kararlı ve aynı sonucu veriyor.
    s.set("weld-vertices", True)
    it = ifcopenshell.geom.iterator(s, f, max(1, multiprocessing.cpu_count() - 1))
    t1 = time.time()
    geo = 0
    if it.initialize():
        while True:
            sh = it.get()
            el = elems.get(sh.guid)
            if el is not None and el.verts is None:
                v = np.asarray(sh.geometry.verts, dtype=np.float64).reshape(-1, 3)
                m = np.asarray(sh.transformation.matrix, dtype=np.float64).reshape(4, 4).T  # sütun öncelikli
                v = v @ m[:3, :3].T + m[:3, 3]
                fa = np.asarray(sh.geometry.faces, dtype=np.int64).reshape(-1, 3)
                if len(fa):
                    el.verts, el.faces = v, fa
                    el.sig = signature(v, fa)
                    geo += 1
            if not it.next():
                break
    t_geo = time.time() - t1
    log(f"{path.name}: geometri {geo} öğe, {t_geo:.1f} sn")
    stats = {
        "file": path.name,
        "mb": round(path.stat().st_size / 1e6, 2),
        "schema": f.schema,
        "app": _app(f),
        "elements": len(elems),
        "withGeometry": geo,
        "duplicateGuids": dup,
        "openSeconds": round(t_open, 1),
        "infoSeconds": round(t_info, 1),
        "geometrySeconds": round(t_geo, 1),
    }
    return elems, stats


def _app(f) -> str | None:
    try:
        a = f.by_type("IfcApplication")[0]
        return f"{a.ApplicationFullName} {a.Version}"
    except (IndexError, AttributeError):
        return None


def info_changes(a: Elem, b: Elem) -> list[dict]:
    out = []
    if a.cls != b.cls:
        out.append({"group": "Sınıf", "key": "", "old": a.cls, "new": b.cls})
    for k in sorted(set(a.info["attrs"]) | set(b.info["attrs"])):
        x, y = a.info["attrs"].get(k), b.info["attrs"].get(k)
        if x != y:
            out.append({"group": "Öznitelik", "key": k, "old": x, "new": y})
    pa, pb = a.info["psets"], b.info["psets"]
    for ps in sorted(set(pa) | set(pb)):
        if ps not in pa:
            out.append({"group": ps, "key": "(küme eklendi)", "old": None, "new": len(pb[ps])})
            continue
        if ps not in pb:
            out.append({"group": ps, "key": "(küme silindi)", "old": len(pa[ps]), "new": None})
            continue
        for k in sorted(set(pa[ps]) | set(pb[ps])):
            x, y = pa[ps].get(k), pb[ps].get(k)
            if x != y:
                out.append({"group": ps, "key": k, "old": x, "new": y})
    return out


def compare(path_a: Path, path_b: Path, out_dir: Path, log=print) -> dict:
    t0 = time.time()
    A, sa = load(path_a, log)
    B, sb = load(path_b, log)
    t_diff = time.time()

    items: list[dict] = []
    deleted = [g for g in A if g not in B]
    added = [g for g in B if g not in A]

    # Yedek eşleme: aynı sınıf + aynı geometri (GUID'i değişmiş öğe)
    rematched: dict[str, str] = {}  # yeni guid → eski guid
    pool: dict[str, list[str]] = {}
    for g in deleted:
        if A[g].sig is not None:
            pool.setdefault(A[g].cls, []).append(g)
    for g in added:
        el = B[g]
        cands = pool.get(el.cls, [])
        for i, old in enumerate(cands):
            if same_geometry(A[old].sig, el.sig):
                rematched[g] = old
                cands.pop(i)
                break
    gone = set(rematched.values())

    def item(status, a: Elem | None, b: Elem | None, geom=False, changes=None):
        e = b or a
        return {
            "guid": e.guid,
            "oldGuid": a.guid if a and b and a.guid != b.guid else None,
            "cls": e.cls,
            "name": e.name,
            "status": status,
            "geometry": geom,
            "changes": changes or [],
        }

    for g, b in B.items():
        if g in A:
            a = A[g]
            geom = not same_geometry(a.sig, b.sig)
            ch = info_changes(a, b)
            items.append(item("modified" if geom or ch else "unchanged", a, b, geom, ch))
        elif g in rematched:
            a = A[rematched[g]]
            ch = info_changes(a, b)
            items.append(item("rematched", a, b, False, ch))
        else:
            items.append(item("added", None, b))
    for g in deleted:
        if g not in gone:
            items.append(item("deleted", A[g], None))

    counts: dict[str, int] = {}
    for it_ in items:
        key = it_["status"]
        counts[key] = counts.get(key, 0) + 1
    geo_changed = sum(1 for x in items if x["status"] == "modified" and x["geometry"])
    info_changed = sum(1 for x in items if x["status"] in ("modified", "rematched") and x["changes"])
    t_diff = time.time() - t_diff

    mesh = write_mesh(A, B, items, out_dir)
    return {
        "a": sa,
        "b": sb,
        "counts": counts,
        "geometryChanged": geo_changed,
        "infoChanged": info_changed,
        "diffSeconds": round(t_diff, 2),
        "totalSeconds": round(time.time() - t0, 1),
        "items": items,
        "mesh": mesh,
    }


def write_mesh(A: dict[str, Elem], B: dict[str, Elem], items: list[dict], out_dir: Path) -> dict:
    """Görüntüleyici için tek ikili dosya. Parça: [model, öğe sırası, köşe başı, köşe sayısı, üçgen başı, üçgen sayısı]."""
    parts = []
    for i, it_ in enumerate(items):
        st = it_["status"]
        if st == "deleted":
            parts.append(("old", i, A[it_["guid"]]))
        else:
            parts.append(("new", i, B[it_["guid"]]))
            if st == "modified" and it_["geometry"]:
                parts.append(("old", i, A[it_["guid"]]))
    parts = [p for p in parts if p[2].verts is not None]
    if not parts:
        return {"parts": [], "center": [0, 0, 0], "file": None}
    lo = np.min([p[2].sig[0] for p in parts], axis=0)
    hi = np.max([p[2].sig[1] for p in parts], axis=0)
    center = (lo + hi) / 2
    vbufs, ibufs, index = [], [], []
    vo = io = 0
    for model, i, el in parts:
        v = (el.verts - center).astype(np.float32)
        fa = el.faces.astype(np.uint32)
        vbufs.append(v.ravel())
        ibufs.append(fa.ravel())
        index.append([model, i, vo, len(v), io, len(fa)])
        vo += len(v)
        io += len(fa)
    verts = np.concatenate(vbufs)
    faces = np.concatenate(ibufs)
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / "mesh.bin"
    with path.open("wb") as f:
        f.write(verts.tobytes())
        f.write(faces.tobytes())
    return {
        "parts": index,
        "center": center.round(3).tolist(),
        "size": (hi - lo).round(3).tolist(),
        "vertexFloats": int(verts.size),
        "indexCount": int(faces.size),
        "file": path.name,
        "mb": round(path.stat().st_size / 1e6, 2),
    }
