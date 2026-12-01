"""DWG spike: model alanındaki üst düzey INSERT'lerin yerleri ve blok adları."""
import sys
import ezdxf
from ezdxf import bbox

doc = ezdxf.readfile(sys.argv[1])
rows = []
for e in doc.modelspace().query("INSERT"):
    b = bbox.extents([e], fast=True)
    if b.has_data:
        rows.append((round(b.extmin.x), round(b.extmin.y), round(b.extmax.x), round(b.extmax.y), e.dxf.name, e.dxf.layer))
rows.sort(key=lambda r: (r[2]-r[0])*(r[3]-r[1]), reverse=True)
for r in rows[:25]:
    print(r)
print("toplam INSERT", len(rows))
