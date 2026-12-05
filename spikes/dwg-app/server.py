"""DWG deneme uygulaması – yerel sunucu (yalnızca 127.0.0.1).

Çalıştırma: python server.py  →  http://127.0.0.1:8765
Ayrıntı: README.md
"""
from __future__ import annotations

import json
import mimetypes
import re
import shutil
import sys
import threading
import time
import traceback
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

import tools
from compare import compare

HERE = Path(__file__).resolve().parent
STATIC = HERE / "static"
WORK = HERE / "work"
WORK.mkdir(exist_ok=True)
PORT = 8765

LOCK = threading.Lock()  # ezdxf iş parçacığı güvenli değil: dönüştürme/çizim sırayla
DOCS: dict[str, object] = {}  # kimlik → okunmuş DXF belgesi


def slug(s: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", s)[:80] or "x"


def result_path(fid: str) -> Path:
    return WORK / fid / "result.json"


def load_result(fid: str) -> dict:
    p = result_path(fid)
    if not p.exists():
        raise LookupError("Dosya bulunamadı")
    return json.loads(p.read_text("utf-8"))


def save_result(fid: str, r: dict) -> None:
    result_path(fid).write_text(json.dumps(r, ensure_ascii=False, indent=2), "utf-8")


def get_doc(fid: str, r: dict):
    if fid not in DOCS:
        doc, _ = tools.read_dxf(WORK / fid / r["dxf"])
        DOCS[fid] = doc
    return DOCS[fid]


def layout_entry(r: dict, name: str) -> dict:
    return r.setdefault("renders", {}).setdefault(name, {})


# --- İşlemler ----------------------------------------------------------------------------------


def upload(name: str, converter: str, body_path: Path) -> dict:
    fid = time.strftime("%Y%m%d-%H%M%S-") + slug(Path(name).stem)[:40]
    d = WORK / fid
    d.mkdir()
    src = d / slug(name)
    shutil.move(str(body_path), src)
    r = {"id": fid, "name": name, "mb": round(src.stat().st_size / 1e6, 2), "converter": None}
    with LOCK:
        tools.setup_support()
        if src.suffix.lower() == ".dwg":
            r["converter"] = converter
            try:
                dxf, secs, log = tools.dwg_to_dxf(src, d, converter)
            except tools.ConvertError as e:
                r["error"] = str(e)
                save_result(fid, r)
                return r
            r["convertSeconds"] = round(secs, 1)
            r["convertLog"] = log[-1500:]
        elif src.suffix.lower() == ".dxf":
            dxf = src
        else:
            raise ValueError("Yalnızca .dwg ya da .dxf")
        r["dxf"] = dxf.name
        r["dxfMb"] = round(dxf.stat().st_size / 1e6, 2)
        try:
            doc, secs = tools.read_dxf(dxf)
        except Exception as e:  # bozuk/okunamayan DXF de bir sonuçtur
            r["error"] = f"DXF okunamadı: {e}"
            save_result(fid, r)
            return r
        DOCS[fid] = doc
        r["readSeconds"] = round(secs, 1)
        r["info"] = tools.doc_info(doc)
    save_result(fid, r)
    return r


def ref_paper(fid: str, r: dict, layout: str) -> tuple[float, float]:
    ref = layout_entry(r, layout).get("ref")
    if not ref:
        raise ValueError("Önce AutoCAD PDF'ini yükleyin")
    import fitz

    rect = fitz.open(str(WORK / fid / Path(ref).name))[0].rect  # döndürme uygulanmış görünen boyut
    return rect.width * 25.4 / 72, rect.height * 25.4 / 72


def render(fid: str, layout: str, ctb: str, fit_ref: bool = False) -> dict:
    r = load_result(fid)
    paper = ref_paper(fid, r, layout) if fit_ref else None
    with LOCK:
        tools.setup_support()
        doc = get_doc(fid, r)
        pdf = WORK / fid / f"ours-{slug(layout)}.pdf"
        out = tools.render_layout(doc, layout, pdf, ctb, paper)
    out["pdf"] = f"/work/{fid}/{pdf.name}"
    out["ctb"] = ctb or None
    out["fitRef"] = fit_ref
    e = layout_entry(r, layout)
    e.update(out)
    save_result(fid, r)
    return r


def reference(fid: str, layout: str, body_path: Path) -> dict:
    r = load_result(fid)
    dst = WORK / fid / f"ref-{slug(layout)}.pdf"
    shutil.move(str(body_path), dst)
    layout_entry(r, layout)["ref"] = f"/work/{fid}/{dst.name}"
    save_result(fid, r)
    return r


def run_compare(fid: str, layout: str) -> dict:
    r = load_result(fid)
    e = layout_entry(r, layout)
    if not e.get("pdf") or not e.get("ref"):
        raise ValueError("Önce paftayı çizin ve AutoCAD PDF'ini yükleyin")
    out_dir = WORK / fid / f"cmp-{slug(layout)}"
    res = compare(WORK / fid / Path(e["ref"]).name, WORK / fid / Path(e["pdf"]).name, out_dir)
    res["diff"] = f"/work/{fid}/{out_dir.name}/diff.png?t={int(time.time())}"
    e["compare"] = res
    save_result(fid, r)
    return r


def notes(fid: str, layout: str, body: dict) -> dict:
    r = load_result(fid)
    e = layout_entry(r, layout)
    for key in ("measurements", "verdict", "comment"):
        if key in body:
            e[key] = body[key]
    save_result(fid, r)
    return r


def all_results() -> list[dict]:
    out = []
    for p in sorted(WORK.glob("*/result.json"), reverse=True):
        try:
            out.append(json.loads(p.read_text("utf-8")))
        except ValueError:
            pass
    return out


def summary() -> str:
    env = tools.environment()
    lines = [
        "# DWG deneme sonuçları",
        "",
        f"- Makine: {env['system']}, {env['cpu']}, {env['cpus']} çekirdek; Python {env['python']}, ezdxf {env['ezdxf']}",
        f"- ODA: {env['oda'] or 'yok'}; LibreDWG: {env['libredwg'] or 'yok'}",
        f"- SHX dizinleri: {len(env['fonts'])}; CTB dizinleri: {len(env['plotStyles'])}",
        "",
    ]
    for r in reversed(all_results()):
        lines.append(f"## {r['name']} ({r['mb']} MB, {r.get('converter') or 'DXF'})")
        if r.get("error"):
            lines += [f"- HATA: {r['error']}", ""]
            continue
        info = r.get("info", {})
        lines.append(
            f"- Dönüştürme {r.get('convertSeconds', '-')} sn, DXF {r.get('dxfMb')} MB, okuma {r.get('readSeconds')} sn; "
            f"{info.get('version')}, {info.get('modelEntities')} model öğesi, xref {len(info.get('xrefs', []))}"
        )
        for name, e in r.get("renders", {}).items():
            parts = [f"- **{name}**:"]
            if "seconds" in e:
                parts.append(
                    f"çizim {e['seconds']} sn, {e['mb']} MB, CTB {e.get('ctb') or 'layout'}"
                    + (", AutoCAD kâğıdına sığdırılmış" if e.get("fitRef") else "")
                )
            c = e.get("compare")
            if c:
                parts.append("F1 " + ", ".join(f"{s['f1']} (±{s['tolMm']} mm)" for s in c["scores"]))
            if e.get("verdict"):
                parts.append(f"görsel değerlendirme: {e['verdict']}")
            lines.append(" ".join(parts))
            for m in e.get("measurements", []):
                lines.append(
                    f"  - ölçü {m.get('label') or ''}: ölçülen {m.get('measured')} / beklenen {m.get('expected') or '-'}"
                )
            if e.get("warnings"):
                lines.append(f"  - uyarılar ({len(e['warnings'])}): " + "; ".join(e["warnings"][:5]))
            if e.get("comment"):
                lines.append(f"  - not: {e['comment']}")
        lines.append("")
    return "\n".join(lines)


# --- HTTP --------------------------------------------------------------------------------------


class Handler(BaseHTTPRequestHandler):
    server_version = "dwg-spike"

    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (time.strftime("%H:%M:%S"), fmt % args))

    def send_json(self, data, status=200):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_file(self, path: Path):
        ctype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        if path.suffix == ".mjs":
            ctype = "text/javascript"
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(path.stat().st_size))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        with path.open("rb") as f:
            shutil.copyfileobj(f, self.wfile)

    def body_to_file(self) -> Path:
        n = int(self.headers.get("Content-Length") or 0)
        tmp = WORK / f".upload-{threading.get_ident()}-{time.time_ns()}"
        with tmp.open("wb") as f:
            while n > 0:
                chunk = self.rfile.read(min(n, 1 << 20))
                if not chunk:
                    break
                f.write(chunk)
                n -= len(chunk)
        return tmp

    def json_body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}")

    def safe(self, root: Path, rel: str) -> Path | None:
        p = (root / unquote(rel)).resolve()
        return p if p.is_file() and root.resolve() in p.parents else None

    def do_GET(self):
        u = urlparse(self.path)
        try:
            if u.path == "/":
                return self.send_file(STATIC / "index.html")
            if u.path.startswith("/static/"):
                p = self.safe(STATIC, u.path[len("/static/") :])
            elif u.path.startswith("/work/"):
                p = self.safe(WORK, u.path[len("/work/") :])
            elif u.path == "/api/env":
                return self.send_json(tools.environment())
            elif u.path == "/api/files":
                return self.send_json(all_results())
            elif u.path == "/api/summary":
                return self.send_json({"markdown": summary()})
            else:
                p = None
            if not p:
                return self.send_json({"error": "Bulunamadı"}, 404)
            self.send_file(p)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_POST(self):
        # Başka bir sitenin tarayıcı üzerinden bu yerel sunucuya istek atmasına karşı (CSRF)
        origin = self.headers.get("Origin")
        if origin and origin not in (f"http://127.0.0.1:{PORT}", f"http://localhost:{PORT}"):
            return self.send_json({"error": "Başka kaynaktan istek reddedildi"}, 403)
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        m = re.fullmatch(r"/api/files/([^/]+)/(render|reference|compare|notes)", u.path)
        try:
            if u.path == "/api/files":
                return self.send_json(upload(q.get("name", "dosya.dwg"), q.get("converter", "oda"), self.body_to_file()))
            if not m:
                return self.send_json({"error": "Bulunamadı"}, 404)
            fid, action = slug(m.group(1)), m.group(2)
            if action == "reference":
                return self.send_json(reference(fid, q["layout"], self.body_to_file()))
            body = self.json_body()
            if action == "render":
                return self.send_json(render(fid, body["layout"], body.get("ctb", ""), bool(body.get("fitRef"))))
            if action == "compare":
                return self.send_json(run_compare(fid, body["layout"]))
            return self.send_json(notes(fid, body["layout"], body))
        except (LookupError, ValueError) as e:
            self.send_json({"error": str(e)}, 400)
        except Exception as e:
            traceback.print_exc()
            self.send_json({"error": f"{type(e).__name__}: {e}"}, 500)


def main():
    env = tools.environment()
    print(f"ODA: {env['oda'] or 'bulunamadı'}  LibreDWG: {env['libredwg'] or 'bulunamadı'}")
    print(f"SHX yazı tipi dizinleri: {env['fonts'] or '-'}")
    print(f"CTB dizinleri: {env['plotStyles'] or '-'}")
    httpd = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    url = f"http://127.0.0.1:{PORT}"
    print(f"Hazır: {url}  (durdurmak için Ctrl+C)")
    if "--no-browser" not in sys.argv:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
