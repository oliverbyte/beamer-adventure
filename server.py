#!/usr/bin/env python3
"""Beamer Adventure - small server without external dependencies.

Start:  python3 server.py   ->  http://localhost:8000

- serves the game from ./static
- stores the level (collision shapes, spawn, projector calibration) in data/level.json
- stores the background (photo or video) in data/background.<ext>
"""
import json
import mimetypes
import os
import subprocess
import sys
import time
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"
DATA = ROOT / "data"
LEVEL = DATA / "level.json"
MAX_UPLOAD = 300 * 1024 * 1024  # 300 MB (Videos)

EXT_BY_TYPE = {
    "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic",
    "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov",
}

DEFAULT_LEVEL = {
    "shapes": [],
    "spawn": {"x": 800, "y": 300},
    "keystone": [[0, 0], [1, 0], [1, 1], [0, 1]],
    "bg": None,
}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(STATIC), **kw)

    # --- helpers ---------------------------------------------------------
    def _json(self, obj, status=200):
        body = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > MAX_UPLOAD:
            raise ValueError("too large")
        return self.rfile.read(n)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    # --- routes ----------------------------------------------------------
    def _backup_level(self):
        """Keep copies of the previous level file (at most one every 20 s, newest 200 kept) in data/backups/."""
        try:
            if not LEVEL.exists():
                return
            bdir = DATA / "backups"
            bdir.mkdir(exist_ok=True)
            files = sorted(bdir.glob("level-*.json"))
            if files and time.time() - files[-1].stat().st_mtime < 20:
                return
            (bdir / time.strftime("level-%Y%m%d-%H%M%S.json")).write_text(LEVEL.read_text())
            for old in files[:-199]:
                old.unlink()
        except OSError:
            pass

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/level":
            level = json.loads(LEVEL.read_text()) if LEVEL.exists() else DEFAULT_LEVEL
            return self._json(level)
        if path.startswith("/data/"):
            f = (DATA / path[len("/data/"):]).resolve()
            if DATA.resolve() in f.parents and f.is_file():
                return self._serve_file(f)
            return self.send_error(404)
        return super().do_GET()

    def _serve_file(self, f: Path):
        """Serve a file with Range support (Safari needs it for <video>)."""
        size = f.stat().st_size
        ctype = mimetypes.guess_type(f.name)[0] or "application/octet-stream"
        start, end = 0, size - 1
        rng = self.headers.get("Range")
        status = 200
        if rng and rng.startswith("bytes="):
            a, _, b = rng[6:].partition("-")
            start = int(a) if a else 0
            end = int(b) if b else size - 1
            status = 206
        length = end - start + 1
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(length))
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        with f.open("rb") as fh:
            fh.seek(start)
            self.wfile.write(fh.read(length))

    def do_POST(self):
        path = urlparse(self.path).path
        try:
            if path == "/api/level":
                level = json.loads(self._body())
                DATA.mkdir(exist_ok=True)
                self._backup_level()
                LEVEL.write_text(json.dumps(level, indent=1))
                return self._json({"ok": True})
            if path == "/api/background":
                ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip()
                ext = EXT_BY_TYPE.get(ctype)
                if not ext:
                    return self._json({"error": f"File type {ctype} is not supported"}, 415)
                DATA.mkdir(exist_ok=True)
                for old in DATA.glob("background.*"):
                    old.unlink()
                name = f"background.{ext}"
                (DATA / name).write_bytes(self._body())
                kind = "video" if ctype.startswith("video/") else "image"
                return self._json({"ok": True, "bg": {"type": kind, "url": f"/data/{name}"}})
        except Exception as e:  # noqa: BLE001
            return self._json({"error": str(e)}, 400)
        self.send_error(404)

    def do_DELETE(self):
        if urlparse(self.path).path == "/api/background":
            for old in DATA.glob("background.*"):
                old.unlink()
            return self._json({"ok": True})
        self.send_error(404)

    def log_message(self, fmt, *args):
        if "/api/" in (args[0] if args else ""):
            sys.stderr.write("[api] " + fmt % args + "\n")


def open_browser(url):
    """Open the game in Chrome app mode with autoplay allowed, so sound works without any click.

    Uses its own Chrome profile (.chrome-profile) because the autoplay flag is ignored when the
    normal Chrome is already running. Falls back to the default browser (sound then starts with
    the first click/key press)."""
    chrome = "/Applications/Google Chrome.app"
    if sys.platform == "darwin" and os.path.exists(chrome):
        subprocess.Popen([
            "open", "-na", "Google Chrome", "--args",
            "--autoplay-policy=no-user-gesture-required",
            f"--user-data-dir={ROOT / '.chrome-profile'}",
            "--no-first-run", "--no-default-browser-check", f"--app={url}",
        ])
    else:
        webbrowser.open(url)


def main():
    port = int(os.environ.get("PORT", "8000"))
    DATA.mkdir(exist_ok=True)
    srv = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print(f"Beamer Adventure running at  http://localhost:{port}")
    print("Press Ctrl+C to quit")
    if "--open" in sys.argv:
        open_browser(f"http://localhost:{port}")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
