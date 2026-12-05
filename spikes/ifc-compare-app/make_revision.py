"""Bir IFC'den denetimli değişikliklerle "sonraki sürüm" üretir (karşılaştırıcıyı sınamak için).

Kullanım: python make_revision.py <girdi.ifc> <çıktı.ifc>
Değişiklikler (ilk uygun öğelerde): 1 silme, 1 taşıma (+200 mm X), 1 özellik değişikliği,
1 ad değişikliği, 1 GUID yenileme (geometri aynı), 1 kopya (yeni GUID, +2 m X). Ne yapıldığı yazdırılır.
"""
import sys

import ifcopenshell
import ifcopenshell.api.root
import ifcopenshell.guid
import ifcopenshell.util.element as uel
import ifcopenshell.util.placement as upl

src, dst = sys.argv[1:3]
f = ifcopenshell.open(src)
skip = ("IfcSpatialStructureElement", "IfcOpeningElement", "IfcVirtualElement", "IfcAnnotation", "IfcGrid")
els = [e for e in f.by_type("IfcProduct") if not any(e.is_a(s) for s in skip) and e.Representation]
with_pset = [e for e in els if any(isinstance(v, (str, float, int)) for p in uel.get_psets(e).values() for k, v in p.items() if k != "id")]
used: set[int] = set()


def pick(pool):
    for e in pool:
        if e.id() not in used:
            used.add(e.id())
            return e
    raise SystemExit("yeterli öğe yok")


def shift(e, dx):
    m = upl.get_local_placement(e.ObjectPlacement)
    # Yerel yerleşim noktasını kaydırmak için: yerleşimin kendi konum noktası (ilişkili yerleşim zinciri korunur)
    loc = e.ObjectPlacement.RelativePlacement.Location
    coords = list(loc.Coordinates)
    unit = ifcopenshell.util.unit.calculate_unit_scale(f)
    coords[0] += dx / unit
    e.ObjectPlacement.RelativePlacement.Location = f.createIfcCartesianPoint(coords)
    return m


import ifcopenshell.util.unit  # noqa: E402

e = pick(els)
print(f"silindi: {e.GlobalId} {e.is_a()} {e.Name}")
ifcopenshell.api.root.remove_product(f, product=e)

e = pick(els)
# Yerleşim başka öğelerle paylaşılıyorsa önce kopyala
e.ObjectPlacement = ifcopenshell.util.element.copy_deep(f, e.ObjectPlacement)
shift(e, 0.2)
print(f"taşındı (+200 mm X): {e.GlobalId} {e.is_a()} {e.Name}")

e = pick(with_pset)
for pname, props in uel.get_psets(e).items():
    for k, v in props.items():
        if k == "id" or not isinstance(v, (str, float, int)) or isinstance(v, bool):
            continue
        pset = f.by_id(props["id"])
        for p in getattr(pset, "HasProperties", []) or []:
            if p.Name == k and p.is_a("IfcPropertySingleValue") and p.NominalValue is not None:
                nv = p.NominalValue
                new = nv.wrappedValue + "-R1" if isinstance(nv.wrappedValue, str) else nv.wrappedValue * 2
                p.NominalValue = f.create_entity(nv.is_a(), new)
                print(f"özellik değişti: {e.GlobalId} {pname}.{k}: {nv.wrappedValue} → {new}")
                break
        else:
            continue
        break
    break

e = pick(els)
old = e.Name
e.Name = (old or "") + " (R1)"
print(f"ad değişti: {e.GlobalId} {old} → {e.Name}")

e = pick(els)
old = e.GlobalId
e.GlobalId = ifcopenshell.guid.new()
print(f"GUID yenilendi: {old} → {e.GlobalId} {e.is_a()} {e.Name}")

e = pick(els)
c = ifcopenshell.api.root.copy_class(f, product=e)
c.ObjectPlacement = ifcopenshell.util.element.copy_deep(f, c.ObjectPlacement)
shift(c, 2.0)
print(f"kopyalandı (+2 m X): {e.GlobalId} → {c.GlobalId} {c.is_a()} {c.Name}")

f.write(dst)
