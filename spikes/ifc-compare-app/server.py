"""IFC karşılaştırma deneme uygulaması – yerel sunucu (yalnızca 127.0.0.1).

Çalıştırma: python server.py  →  http://127.0.0.1:8766
Ayrıntı: README.md
"""
from __future__ import annotations

import json
import mimetypes
import multiprocessing
import platform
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

import ifcopenshell

import diff

HERE = Path(__file__).resolve().parent
STATIC = HERE / "static"
WORK = HERE / "work"
FILES = WORK / "files"
RUNS = WORK / "runs"
for d in (FILES, RUNS):
    d.mkdir(parents=True, exist_ok=True)
PORT = 8766
THREE_VERSION = "0.187.0"  # ürünle aynı
LOCK = threading.Lock()  # karşılaştırmalar sırayla (bellek)
JOBS: dict[str, dict] = {}  # çalışan işin durumu ve günlüğü


def slug(s: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", s)[:80] or "x"


def environment() -> dict:
    return {
        "system": f"{platform.system()} {platform.release()}",
        "cpu": platform.processor() or platform.machine(),
        "cpus": multiprocessing.cpu_count(),
        "python": platform.python_version(),
        "ifcopenshell": ifcopenshell.version,
    }


def list_files() -> list[dict]:
    out = []
    for p in sorted(FILES.glob("*.ifc"), reverse=True):
        fid, _, name = p.name.partition("__")
        out.append({"id": fid, "name": name, "mb": round(p.stat().st_size / 1e6, 2)})
    return out


def file_path(fid: str) -> Path:
    hits = list(FILES.glob(f"{slug(fid)}__*.ifc"))
    if not hits:
        raise LookupError("Dosya bulunamadı")
    return hits[0]


def run_dir(rid: str) -> Path:
    return RUNS / slug(rid)


def load_run(rid: str) -> dict:
    if JOBS.get(rid, {}).get("status") == "running":
        return JOBS[rid]
    p = run_dir(rid) / "result.json"
    if not p.exists():
        if rid in JOBS:
            return JOBS[rid]
        raise LookupError("Karşılaştırma bulunamadı")
    return json.loads(p.read_text("utf-8"))


def save_run(rid: str, r: dict) -> None:
    # Atomik: yoklayan istek yarım dosya okumasın
    tmp = run_dir(rid) / "result.json.tmp"
    tmp.write_text(json.dumps(r, ensure_ascii=False), "utf-8")
    tmp.replace(run_dir(rid) / "result.json")


def start_run(a: str, b: str) -> dict:
    pa, pb = file_path(a), file_path(b)
    rid = time.strftime("%Y%m%d-%H%M%S")
    run_dir(rid).mkdir()
    job = {"id": rid, "status": "running", "log": [], "aName": pa.name.split("__", 1)[1], "bName": pb.name.split("__", 1)[1]}
    JOBS[rid] = job

    def log(msg: str):
        msg = re.sub(r"\d{17}__", "", msg)  # dosya kimliği öneki
        job["log"].append(f"{time.strftime('%H:%M:%S')} {msg}")
        print(msg)

    def work():
        try:
            with LOCK:
                log("Başladı")
                res = diff.compare(pa, pb, run_dir(rid), log)
            res.update({"id": rid, "status": "done", "log": job["log"], "aName": job["aName"], "bName": job["bName"]})
            if res["mesh"].get("file"):
                res["mesh"]["url"] = f"/work/runs/{rid}/{res['mesh']['file']}"
            save_run(rid, res)
            log("Bitti")
            job["status"] = "done"
        except Exception as e:  # dosyanın açılamaması da bir sonuçtur
            traceback.print_exc()
            job.update(status="error", error=f"{type(e).__name__}: {e}")
            save_run(rid, job)

    threading.Thread(target=work, daemon=True).start()
    return job


def list_runs() -> list[dict]:
    out = []
    for p in sorted(RUNS.glob("*/result.json"), reverse=True):
        try:
            r = json.loads(p.read_text("utf-8"))
        except ValueError:
            continue
        out.append({k: r.get(k) for k in ("id", "status", "aName", "bName", "counts", "totalSeconds", "verdict", "error")})
    for rid, j in JOBS.items():
        if j["status"] == "running":
            out.insert(0, {"id": rid, "status": "running", "aName": j["aName"], "bName": j["bName"]})
    return out


def notes(rid: str, body: dict) -> dict:
    r = load_run(rid)
    for k in ("verdict", "comment", "checks"):
        if k in body:
            r[k] = body[k]
    save_run(rid, r)
    return {"ok": True}


STATUS = {
    "added": "eklenen",
    "deleted": "silinen",
    "modified": "değişen",
    "rematched": "GUID'i değişmiş",
    "unchanged": "aynı",
}


def summary() -> str:
    env = environment()
    lines = [
        "# IFC karşılaştırma deneme sonuçları",
        "",
        f"- Makine: {env['system']}, {env['cpu']}, {env['cpus']} çekirdek; Python {env['python']}, ifcopenshell {env['ifcopenshell']}",
        "",
    ]
    for p in sorted(RUNS.glob("*/result.json")):
        r = json.loads(p.read_text("utf-8"))
        lines.append(f"## {r.get('aName')} → {r.get('bName')}")
        if r.get("status") != "done":
            lines += [f"- HATA: {r.get('error')}", ""]
            continue
        for k in ("a", "b"):
            s = r[k]
            lines.append(
                f"- {'Eski' if k == 'a' else 'Yeni'}: {s['mb']} MB, {s['schema']}, {s.get('app') or '?'}; "
                f"{s['elements']} öğe ({s['withGeometry']} geometrili), yinelenen GUID {s['duplicateGuids']}; "
                f"açma {s['openSeconds']} + bilgi {s['infoSeconds']} + geometri {s['geometrySeconds']} sn"
            )
        c = r["counts"]
        lines.append("- Sonuç: " + ", ".join(f"{STATUS[k]} {c.get(k, 0)}" for k in STATUS))
        lines.append(
            f"- Geometrisi değişen {r['geometryChanged']}, bilgisi değişen {r['infoChanged']}; toplam {r['totalSeconds']} sn; "
            f"görüntüleyici verisi {r['mesh'].get('mb', 0)} MB"
        )
        if r.get("checks"):
            for q, a in r["checks"].items():
                lines.append(f"  - {q}: {a}")
        if r.get("verdict"):
            lines.append(f"- Değerlendirme: {r['verdict']}")
        if r.get("comment"):
            lines.append(f"- Not: {r['comment']}")
        lines.append("")
    return "\n".join(lines)


class Handler(BaseHTTPRequestHandler):
    server_version = "ifc-compare-spike"

    def log_message(self, fmt, *args):
        if "/api/runs/" not in (args[0] if args else ""):  # yoklama istekleri günlüğü doldurmasın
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
        if path.suffix in (".js", ".mjs"):
            ctype = "text/javascript"
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(path.stat().st_size))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        with path.open("rb") as f:
            shutil.copyfileobj(f, self.wfile)

    def safe(self, root: Path, rel: str) -> Path | None:
        p = (root / unquote(rel)).resolve()
        return p if p.is_file() and root.resolve() in p.parents else None

    def do_GET(self):
        u = urlparse(self.path)
        try:
            if u.path == "/":
                return self.send_file(STATIC / "index.html")
            if u.path.startswith("/vendor/three/"):
                # Yerel kopya varsa o, yoksa CDN (import map tek adres ister)
                rel = u.path[len("/vendor/three/") :]
                local = self.safe(STATIC / "vendor" / "three", rel)
                if local:
                    return self.send_file(local)
                self.send_response(302)
                self.send_header("Location", f"https://cdn.jsdelivr.net/npm/three@{THREE_VERSION}/{rel}")
                self.end_headers()
                return
            if u.path == "/api/env":
                return self.send_json(environment())
            if u.path == "/api/files":
                return self.send_json(list_files())
            if u.path == "/api/runs":
                return self.send_json(list_runs())
            if u.path == "/api/summary":
                return self.send_json({"markdown": summary()})
            m = re.fullmatch(r"/api/runs/([^/]+)", u.path)
            if m:
                return self.send_json(load_run(m.group(1)))
            p = None
            if u.path.startswith("/static/"):
                p = self.safe(STATIC, u.path[len("/static/") :])
            elif u.path.startswith("/work/runs/"):
                p = self.safe(RUNS, u.path[len("/work/runs/") :])
            if not p:
                return self.send_json({"error": "Bulunamadı"}, 404)
            self.send_file(p)
        except LookupError as e:
            self.send_json({"error": str(e)}, 404)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_POST(self):
        # Başka bir sitenin tarayıcı üzerinden bu yerel sunucuya istek atmasına karşı (CSRF)
        origin = self.headers.get("Origin")
        if origin and origin not in (f"http://127.0.0.1:{PORT}", f"http://localhost:{PORT}"):
            return self.send_json({"error": "Başka kaynaktan istek reddedildi"}, 403)
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path == "/api/files":
                name = q.get("name", "model.ifc")
                if not name.lower().endswith(".ifc"):
                    raise ValueError("Yalnızca .ifc")
                fid = time.strftime("%Y%m%d%H%M%S") + f"{time.time_ns() % 1000:03d}"
                dst = FILES / f"{fid}__{slug(name)}"
                n = int(self.headers.get("Content-Length") or 0)
                with dst.open("wb") as f:
                    while n > 0:
                        chunk = self.rfile.read(min(n, 1 << 20))
                        if not chunk:
                            break
                        f.write(chunk)
                        n -= len(chunk)
                return self.send_json({"id": fid, "name": slug(name), "mb": round(dst.stat().st_size / 1e6, 2)})
            n = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(n) or b"{}")
            if u.path == "/api/runs":
                return self.send_json(start_run(body["a"], body["b"]))
            m = re.fullmatch(r"/api/runs/([^/]+)/notes", u.path)
            if m:
                return self.send_json(notes(m.group(1), body))
            self.send_json({"error": "Bulunamadı"}, 404)
        except (LookupError, ValueError, KeyError) as e:
            self.send_json({"error": str(e)}, 400)
        except Exception as e:
            traceback.print_exc()
            self.send_json({"error": f"{type(e).__name__}: {e}"}, 500)


def main():
    env = environment()
    print(f"ifcopenshell {env['ifcopenshell']}, {env['cpus']} çekirdek")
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
    # Windows: geometri iş parçacıkları ifcopenshell içinde; çok işlemcili başlatma gerekmez
    main()
