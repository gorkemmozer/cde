"""DWG spike: blokları açınca (INSERT → sanal varlıklar) model alanında kaç çizim öğesi çıktığını sayar."""
import sys, time, collections, resource
import ezdxf
from ezdxf import disassemble

doc = ezdxf.readfile(sys.argv[1])
t = time.time()
counts = collections.Counter()
n = 0
for e in disassemble.recursive_decompose(doc.modelspace()):
    counts[e.dxftype()] += 1
    n += 1
print(f"açılmış öğe {n}, {time.time()-t:.1f} sn, bellek {resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024:.0f} MB")
print(counts.most_common(15))
