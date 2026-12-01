"""DWG spike: boş görünen viewport'un baktığı model bölgesinde ne var, viewport'ta katman dondurma var mı?"""
import sys, collections
import ezdxf
from ezdxf import bbox

doc = ezdxf.readfile(sys.argv[1])
ps = doc.paperspace(sys.argv[2])
vp = [v for v in ps.query("VIEWPORT") if v.dxf.id == int(sys.argv[3])][0]
d = vp.dxf
w = d.width * d.view_height / d.height
t = d.view_target_point
print("view_target_point", t)
cx, cy = d.view_center_point.x + t.x, d.view_center_point.y + t.y
x0, x1, y0, y1 = cx - w / 2, cx + w / 2, cy - d.view_height / 2, cy + d.view_height / 2
print("bölge", round(x0), round(x1), round(y0), round(y1), "flags", d.flags, "layer", d.layer)
print("frozen_layers", vp.frozen_layers[:10] if vp.frozen_layers else [])
print("view_direction", d.view_direction_vector, "twist", d.view_twist_angle, "ucs", d.get("ucs_origin"))
hits = collections.Counter()
layers = collections.Counter()
for e in doc.modelspace():
    b = bbox.extents([e], fast=True)
    if not b.has_data:
        continue
    if b.extmax.x < x0 or b.extmin.x > x1 or b.extmax.y < y0 or b.extmin.y > y1:
        continue
    hits[e.dxftype()] += 1
    layers[e.dxf.layer] += 1
print("bölgede üst düzey varlık", sum(hits.values()), hits.most_common(8))
print("katmanlar", layers.most_common(8))
for name, _ in layers.most_common(8):
    l = doc.layers.get(name)
    print(f"  {name}: kapalı={l.is_off()} dondurulmuş={l.is_frozen()} vp_overrides={bool(l.get_vp_overrides().has_overrides(vp.dxf.handle)) if hasattr(l.get_vp_overrides(),'has_overrides') else '?'}")
