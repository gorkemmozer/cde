"""DWG spike: DXF'teki VIEWPORT varlıklarında ham 341 (viewport'ta dondurulmuş katman) kodlarını sayar."""
import sys
from ezdxf.lldxf.tagger import ascii_tags_loader

counts = []
in_vp = False
n341 = 0
with open(sys.argv[1], encoding="utf8", errors="replace") as f:
    for tag in ascii_tags_loader(f):
        if tag.code == 0:
            if in_vp:
                counts.append(n341)
            in_vp = tag.value == "VIEWPORT"
            n341 = 0
        elif in_vp and tag.code == 341:
            n341 += 1
print("VIEWPORT sayısı", len(counts), "dondurma listesi olan", sum(1 for c in counts if c), "en çok", max(counts or [0]))
