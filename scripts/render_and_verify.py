#!/usr/bin/env python3
"""Render high-DPI World mtDNA 1-page poster PNG/PDF, og.png, and verify all 5 tabs + Dusk + mobile in headless Chrome."""
import base64
import http.server
import json
import shutil
import socket
import socketserver
import subprocess
import tempfile
import threading
import time
import urllib.request
from pathlib import Path
import websocket

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
POSTER_DIR = ROOT / "poster"
PUBLIC_DIR = ROOT / "public"
VERIFY_DIR = Path("/tmp/mtdna-world-verify")


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def start_server():
    class QuietServer(socketserver.TCPServer):
        allow_reuse_address = True

    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(DIST), **kwargs)

        def log_message(self, format, *args):
            pass

    httpd = QuietServer(("127.0.0.1", 0), QuietHandler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, port


def start_chrome():
    cdp_port = free_port()
    user_dir = tempfile.mkdtemp(prefix="mtdna-world-chrome-")
    chrome = shutil.which("google-chrome") or shutil.which("chromium") or "google-chrome"
    proc = subprocess.Popen(
        [chrome, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", f"--remote-debugging-port={cdp_port}", f"--user-data-dir={user_dir}", "about:blank"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    base = f"http://127.0.0.1:{cdp_port}"
    deadline = time.time() + 15
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"{base}/json/version", timeout=1) as r:
                if r.status == 200:
                    return proc, base, user_dir
        except Exception:
            time.sleep(0.15)
    proc.terminate()
    raise RuntimeError("Headless Chrome did not start")


class Cdp:
    def __init__(self, base: str, url: str):
        self.base = base
        req = urllib.request.Request(f"{base}/json/new?{url}", method="PUT")
        with urllib.request.urlopen(req, timeout=10) as r:
            info = json.loads(r.read())
        self.tid = info["id"]
        self.ws = websocket.create_connection(info["webSocketDebuggerUrl"], timeout=30)
        self.mid = 0
        self.errors = []

    def send(self, method: str, params=None):
        self.mid += 1
        cid = self.mid
        self.ws.send(json.dumps({"id": cid, "method": method, "params": params or {}}))
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get("method") == "Runtime.exceptionThrown":
                self.errors.append(msg["params"]["exceptionDetails"].get("text", "Exception"))
            elif msg.get("method") == "Log.entryAdded":
                e = msg["params"].get("entry", {})
                if e.get("level") == "error":
                    self.errors.append(e.get("text", "Console error"))
            if msg.get("id") == cid:
                return msg.get("result", {})

    def eval(self, expr: str):
        return self.send("Runtime.evaluate", {"expression": expr, "returnByValue": True, "awaitPromise": True}).get("result", {}).get("value")

    def close(self):
        try:
            self.ws.close()
        finally:
            try:
                urllib.request.urlopen(f"{self.base}/json/close/{self.tid}", timeout=5)
            except Exception:
                pass


def wait_for(cdp: Cdp, expr: str, timeout=15.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if cdp.eval(expr):
            return True
        time.sleep(0.15)
    return False


def main():
    POSTER_DIR.mkdir(parents=True, exist_ok=True)
    VERIFY_DIR.mkdir(parents=True, exist_ok=True)
    PUBLIC_DIR.mkdir(parents=True, exist_ok=True)

    httpd, port = start_server()
    proc, cdp_base, user_dir = start_chrome()
    url_base = f"http://127.0.0.1:{port}"
    try:
        # 1. Poster PNG & PDF
        p = Cdp(cdp_base, f"{url_base}/poster.html")
        p.send("Runtime.enable")
        p.send("Log.enable")
        p.send("Emulation.setDeviceMetricsOverride", {"width": 1600, "height": 1120, "deviceScaleFactor": 2, "mobile": False})
        assert wait_for(p, "document.body.dataset.posterReady === 'true'"), "Poster did not become ready"
        time.sleep(0.4)
        png = base64.b64decode(p.send("Page.captureScreenshot", {"format": "png"})["data"])
        (POSTER_DIR / "MTDNA-World-Atlas-2026-12.png").write_bytes(png)
        pdf = base64.b64decode(p.send("Page.printToPDF", {"printBackground": True, "preferCSSPageSize": True})["data"])
        (POSTER_DIR / "MTDNA-World-Atlas-2026-12.pdf").write_bytes(pdf)
        print(f"Wrote poster PNG ({len(png):,} bytes) & PDF ({len(pdf):,} bytes) | Errors: {p.errors}")
        # Also write 1200x630 og.png preview
        p.send("Emulation.setDeviceMetricsOverride", {"width": 1200, "height": 630, "deviceScaleFactor": 1, "mobile": False})
        og = base64.b64decode(p.send("Page.captureScreenshot", {"format": "png", "clip": {"x": 0, "y": 0, "width": 1200, "height": 630, "scale": 1}})["data"])
        (PUBLIC_DIR / "og.png").write_bytes(og)
        p.close()

        # 2. App tabs + Dusk + Mobile
        app = Cdp(cdp_base, f"{url_base}/")
        app.send("Runtime.enable")
        app.send("Log.enable")
        app.send("Emulation.setDeviceMetricsOverride", {"width": 1440, "height": 1000, "deviceScaleFactor": 1, "mobile": False})
        assert wait_for(app, "document.body.dataset.atlasReady === 'true'"), "App did not become ready"
        time.sleep(0.4)

        tabs = [("tab-ltt", "01-ltt"), ("tab-phylo", "02-phylo"), ("tab-ancient", "03-ancient"), ("tab-global", "04-global"), ("tab-compare", "05-compare")]
        for tid, name in tabs:
            app.eval(f"document.getElementById('{tid}').click()")
            time.sleep(0.9 if tid == "tab-ancient" else 0.35)
            data = base64.b64decode(app.send("Page.captureScreenshot", {"format": "png"})["data"])
            (VERIFY_DIR / f"{name}.png").write_bytes(data)
            print(f"Captured {name}.png")

        # Dusk screenshot on phylo
        app.eval("document.documentElement.setAttribute('data-theme','dusk'); document.getElementById('tab-phylo').click();")
        time.sleep(0.35)
        (VERIFY_DIR / "06-phylo-dusk.png").write_bytes(base64.b64decode(app.send("Page.captureScreenshot", {"format": "png"})["data"]))

        # Mobile 390px overflow check
        app.eval("document.documentElement.removeAttribute('data-theme'); document.getElementById('tab-ltt').click();")
        app.send("Emulation.setDeviceMetricsOverride", {"width": 390, "height": 844, "deviceScaleFactor": 1, "mobile": True})
        time.sleep(0.4)
        ov = app.eval("document.documentElement.scrollWidth - window.innerWidth")
        (VERIFY_DIR / "07-mobile-ltt.png").write_bytes(base64.b64decode(app.send("Page.captureScreenshot", {"format": "png"})["data"]))
        print(f"Mobile 390px overflow: {ov}px | App JS/Console errors: {app.errors}")
        assert not app.errors, f"JS/Console errors: {app.errors}"
        assert ov <= 2, f"Mobile overflow too large: {ov}px"
        app.close()
    finally:
        proc.terminate()
        proc.wait(timeout=5)
        httpd.shutdown()
        shutil.rmtree(user_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
