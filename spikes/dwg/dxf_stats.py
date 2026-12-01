"""DWG spike: ODA'nın ürettiği DXF'nin içeriğini sayar (layout, katman, varlık türleri, xref, font)."""
import sys, time, collections, resource
import ezdxf

t = time.time()
doc = ezdxf.readfile(sys.argv[1])
print(f"okuma {time.time()-t:.1f} sn, bellek {resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024:.0f} MB")
print("DXF sürümü", doc.dxfversion, "birim $INSUNITS", doc.header.get("$INSUNITS"), "$MEASUREMENT", doc.header.get("$MEASUREMENT"))
print("layoutlar", [l.name for l in doc.layouts])
print("katman sayısı", len(doc.layers))
xrefs = [b.name for b in doc.blocks if b.block.is_xref]
print("xref blokları", xrefs[:20], len(xrefs))
fonts = collections.Counter((s.dxf.font, s.dxf.get("bigfont", "")) for s in doc.styles)
print("yazı stilleri/fontlar", fonts.most_common(15))
for layout in doc.layouts:
    c = collections.Counter(e.dxftype() for e in layout)
    print(f"[{layout.name}] {sum(c.values())} varlık", c.most_common(12))
blk = collections.Counter(e.dxftype() for b in doc.blocks for e in b)
print("bloklar içinde", sum(blk.values()), blk.most_common(12))
ext = doc.header.get("$EXTMIN"), doc.header.get("$EXTMAX")
print("model sınırları", ext)
