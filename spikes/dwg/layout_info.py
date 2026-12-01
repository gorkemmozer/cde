"""DWG spike: bir layout'un kağıt ayarı ve viewport'ları (merkez, boyut, ölçek, dondurulmuş katman sayısı)."""
import sys
import ezdxf

doc = ezdxf.readfile(sys.argv[1])
for name in sys.argv[2:]:
    ps = doc.paperspace(name)
    d = ps.dxf_layout.dxf
    print(f"[{name}] kağıt {d.paper_width}x{d.paper_height} mm, limits {ps.dxf_layout.dxf.limmin}-{ps.dxf_layout.dxf.limmax}")
    xs = [e for e in ps if e.dxftype() != "VIEWPORT"]
    for vp in ps.query("VIEWPORT"):
        v = vp.dxf
        frozen = len(vp.frozen_layers) if hasattr(vp, "frozen_layers") else "?"
        scale = v.height / v.view_height if v.view_height else 0
        print(f"  VP id={v.id} merkez={tuple(round(c) for c in v.center)} boyut={v.width:.0f}x{v.height:.0f} "
              f"görünüm_merkez={tuple(round(c) for c in v.view_center_point)} görünüm_yük={v.view_height:.0f} ölçek=1:{1/scale if scale else 0:.0f} "
              f"dondurulmuş={frozen} durum={v.status} clip={v.get('clipping_boundary_handle', None)}")
