#!/usr/bin/env python3
"""Render high-DPI World mtDNA 1-page poster PNG/PDF, og.png, and verify all 5 tabs + Dusk + mobile in headless Chrome."""
import base64
import http.server
import json
import os
import shutil
import socket
import socketserver
import subprocess
import sys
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
VERIFY_DIR = Path(os.environ.get("VERIFY_DIR") or str(Path(tempfile.gettempdir()) / "mtdna-world-verify"))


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
        stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
    )
    base = f"http://127.0.0.1:{cdp_port}"
    deadline = time.time() + 15
    while time.time() < deadline:
        rc = proc.poll()
        if rc is not None:
            err_msg = (proc.stderr.read() if proc.stderr else b"").decode("utf-8", errors="replace").strip()
            shutil.rmtree(user_dir, ignore_errors=True)
            raise RuntimeError(f"Headless Chrome exited early with code {rc}: {err_msg}")
        try:
            with urllib.request.urlopen(f"{base}/json/version", timeout=1) as r:
                if r.status == 200:
                    return proc, base, user_dir
        except Exception:
            time.sleep(0.15)
    proc.terminate()
    try:
        proc.wait(timeout=5)
    except Exception:
        proc.kill()
    shutil.rmtree(user_dir, ignore_errors=True)
    raise RuntimeError("Headless Chrome did not start within 15s")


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
            raw = self.ws.recv()
            if not raw:
                raise RuntimeError("CDP WebSocket closed unexpectedly before response")
            msg = json.loads(raw)
            if msg.get("method") == "Runtime.exceptionThrown":
                self.errors.append(msg["params"]["exceptionDetails"].get("text", "Exception"))
            elif msg.get("method") == "Log.entryAdded":
                e = msg["params"].get("entry", {})
                if e.get("level") == "error":
                    self.errors.append(e.get("text", "Console error"))
            elif msg.get("method") == "Network.responseReceived":
                resp = msg["params"].get("response", {})
                r_url = resp.get("url", "")
                status = resp.get("status", 200)
                if r_url.startswith("http://127.0.0.1") and status >= 400:
                    self.errors.append(f"HTTP {status}: {r_url}")
            if msg.get("id") == cid:
                return msg.get("result", {})

    def key(self, key_name: str, code: str = "", vk: int = 0):
        self.send("Input.dispatchKeyEvent", {"type": "rawKeyDown", "key": key_name, "code": code or key_name, "windowsVirtualKeyCode": vk})
        self.send("Input.dispatchKeyEvent", {"type": "keyUp", "key": key_name, "code": code or key_name, "windowsVirtualKeyCode": vk})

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
    completed = False
    try:
        # 1. Poster PNG & PDF
        p = Cdp(cdp_base, f"{url_base}/poster.html")
        p.send("Runtime.enable")
        p.send("Log.enable")
        p.send("Network.enable")
        p.send("Emulation.setDeviceMetricsOverride", {"width": 1600, "height": 1120, "deviceScaleFactor": 2, "mobile": False})
        assert wait_for(p, "document.body.dataset.posterReady === 'true'"), "Poster did not become ready"
        time.sleep(0.4)
        png = base64.b64decode(p.send("Page.captureScreenshot", {"format": "png"})["data"])
        (POSTER_DIR / "MTDNA-World-Atlas-2026-12.png").write_bytes(png)
        pdf = base64.b64decode(p.send("Page.printToPDF", {"printBackground": True, "preferCSSPageSize": True})["data"])
        (POSTER_DIR / "MTDNA-World-Atlas-2026-12.pdf").write_bytes(pdf)
        print(f"Wrote poster PNG ({len(png):,} bytes) & PDF ({len(pdf):,} bytes) | Errors: {p.errors}")
        assert not p.errors, f"Poster errors: {p.errors}"
        # Also write 1200x630 og.png preview
        p.send("Emulation.setDeviceMetricsOverride", {"width": 1200, "height": 630, "deviceScaleFactor": 1, "mobile": False})
        og = base64.b64decode(p.send("Page.captureScreenshot", {"format": "png", "clip": {"x": 0, "y": 0, "width": 1200, "height": 630, "scale": 1}})["data"])
        (PUBLIC_DIR / "og.png").write_bytes(og)
        p.close()

        # 2. App tabs + Interactive Checks + Dusk + Mobile (all 5 tabs)
        app = Cdp(cdp_base, f"{url_base}/")
        app.send("Runtime.enable")
        app.send("Log.enable")
        app.send("Network.enable")
        app.send("Emulation.setDeviceMetricsOverride", {"width": 1440, "height": 1000, "deviceScaleFactor": 1, "mobile": False})
        assert wait_for(app, "document.body.dataset.atlasReady === 'true'"), "App did not become ready"
        time.sleep(0.5)

        tabs = [("tab-ltt", "01-ltt"), ("tab-phylo", "02-phylo"), ("tab-ancient", "03-ancient"), ("tab-global", "04-global"), ("tab-compare", "05-compare")]
        for tid, name in tabs:
            app.eval(f"document.getElementById('{tid}').click()")
            time.sleep(0.9 if tid == "tab-ancient" else 0.35)
            data = base64.b64decode(app.send("Page.captureScreenshot", {"format": "png"})["data"])
            (VERIFY_DIR / f"{name}.png").write_bytes(data)
            print(f"Captured {name}.png")

        # Verify footer hits.sh badge & companion links & .tablist
        footer_chk = app.eval("""({
          hitsImg: !!document.querySelector('footer img[src*="hits.sh/davrock.github.io/mtdna-world-atlas.svg"]'),
          footerLinks: Array.from(document.querySelectorAll('footer a')).map(a => a.textContent.trim()).filter(Boolean),
          companionCount: document.querySelectorAll('.companion-card').length,
          hasTablist: !!document.querySelector('.nav-wrap > .tablist[role="tablist"]'),
          hasKbdHint: !!document.querySelector('.search-input-wrap > .search-kbd-hint kbd'),
        })""")
        print("STRUCTURE CHECK:", footer_chk)
        assert footer_chk["hitsImg"], "Missing hits.sh visit counter badge!"
        assert footer_chk["companionCount"] == 4, f"Expected 4 companion cards, got {footer_chk['companionCount']}"
        assert footer_chk["hasTablist"], "Missing .nav-wrap > .tablist!"
        assert footer_chk["hasKbdHint"], "Missing .search-input-wrap > .search-kbd-hint!"

        # Universal Search 2.0: mutation hit + ArrowDown + Enter + ?clade=&via= propagation
        app.eval("document.getElementById('tab-ltt').click(); window.scrollTo(0, 0);")
        time.sleep(0.2)
        app.eval("""(() => {
          const i = document.getElementById('atlas-lookup-input');
          i.focus();
          i.value = 'A12308G';
          i.dispatchEvent(new Event('input', {bubbles: true}));
        })()""")
        time.sleep(0.25)
        dropdown_chk = app.eval("""({
          visible: !document.getElementById('usearch-listbox').hidden,
          hasGroupCat: document.querySelectorAll('.usearch-cat').length > 0,
          hasVarHit: !!document.querySelector('.usearch-opt[data-kind="variant"][data-val="U"]'),
          hasFoot: !!document.querySelector('.usearch-foot'),
        })""")
        assert dropdown_chk["visible"] and dropdown_chk["hasGroupCat"] and dropdown_chk["hasVarHit"] and dropdown_chk["hasFoot"], f"Universal search dropdown failed: {dropdown_chk}"
        app.key("ArrowDown", "ArrowDown", 40)
        time.sleep(0.15)
        selected_id = app.eval("document.getElementById('atlas-lookup-input').getAttribute('aria-activedescendant')")
        assert selected_id and app.eval(f"document.getElementById('{selected_id}')?.getAttribute('aria-selected') === 'true'"), "ArrowDown aria-selected failed!"
        app.key("Enter", "Enter", 13)
        time.sleep(0.35)
        card_chk = app.eval("""({
          cardOpen: !document.getElementById('atlas-lookup-results').hidden,
          title: document.getElementById('cc-title')?.textContent || '',
          hasBurials: (document.querySelector('#atlas-lookup-results')?.innerText || '').includes('Closest ancient burials'),
          tierHref: document.querySelector('.tier-crumbs a.tier-link')?.getAttribute('href') || '',
        })""")
        assert card_chk["cardOpen"] and card_chk["title"].startswith("U"), f"Enter on mutation hit did not open clade card: {card_chk}"
        assert "clade=U" in card_chk["tierHref"] and "via=" in card_chk["tierHref"], f"Sibling tier-link missing ?clade=&via=: {card_chk}"
        app.eval("document.querySelector('[data-cc=\"close\"]')?.click()")
        time.sleep(0.15)
        assert app.eval("document.getElementById('atlas-lookup-results').hidden"), "Close clade card failed!"

        # Check nearest-ancestor-first via order for U5a1
        app.eval("document.querySelector('.example-chip[data-try=\"U5a1\"]')?.click()")
        time.sleep(0.25)
        u5_href = app.eval("document.querySelector('.tier-crumbs a.tier-link')?.getAttribute('href') || ''")
        assert "clade=U5a1" in u5_href and "via=U5a" in u5_href, f"via not nearest-ancestor-first: {u5_href}"
        app.eval("document.querySelector('[data-cc=\"close\"]')?.click()")

        # Verify interactive 5-Act Next button
        app.eval("document.getElementById('tab-ltt').click(); document.getElementById('story-next-btn').click();")
        time.sleep(0.25)
        assert not app.eval("document.getElementById('story-act-callout').hidden"), "5-Act callout did not open!"

        # Verify Mutation Lookup A12308G + A263G! back-mutation badge + scatter chart
        app.eval("document.getElementById('tab-phylo').click();")
        time.sleep(0.35)
        app.eval("(() => { const i = document.getElementById('variant-search-input'); i.value = 'A12308G'; i.dispatchEvent(new Event('input', {bubbles:true})); })()")
        time.sleep(0.25)
        var_text = app.eval("document.getElementById('variant-search-results').innerText") or ""
        assert "U" in var_text and "Clade page" in var_text and "Compare MRCA" in var_text, f"A12308G lookup failed: {var_text}"
        app.eval("(() => { const i = document.getElementById('variant-search-input'); i.value = 'A263G!'; i.dispatchEvent(new Event('input', {bubbles:true})); })()")
        time.sleep(0.2)
        bang_text = app.eval("document.getElementById('variant-search-results').innerText") or ""
        assert "Back-mutation" in bang_text, f"A263G! back-mutation normalization failed: {bang_text}"
        assert app.eval("document.querySelectorAll('#phylo-scatter circle').length > 50"), "Scatter plot empty!"
        app.eval("document.querySelector('#variant-search-input').scrollIntoView({block:'center'})")
        time.sleep(0.25)
        (VERIFY_DIR / "02b-phylo-variants.png").write_bytes(base64.b64decode(app.send("Page.captureScreenshot", {"format": "png"})["data"]))

        # Verify Ancient Era Jump + Modern Hotspot Overlay + Co-Burials + Y-DNA Filter + Sites Explorer + Dual-Lineage + Reset
        app.eval("document.getElementById('tab-ancient').click();")
        time.sleep(0.6)
        anc_chk = app.eval("""({
          hasYdnaSel: !!document.getElementById('anc-filter-ydna'),
          hasReset: !!document.getElementById('anc-filter-reset'),
          hasDeepLinks: !!document.querySelector('#anc-detail .anc-deep-links'),
          coburialCount: document.querySelectorAll('#anc-detail .anc-coburial-chip').length,
          hasSitesExplorer: !!document.getElementById('anc-sites-explorer'),
          siteCards: document.querySelectorAll('#anc-sites-explorer .anc-site-card').length,
          dualChips: document.querySelectorAll('#anc-sites-explorer .anc-dual-chip').length,
          hasExportJson: !!document.getElementById('export-anc-json'),
        })""")
        assert anc_chk["hasYdnaSel"] and anc_chk["hasReset"] and anc_chk["hasDeepLinks"], f"Ancient detail/filter controls missing: {anc_chk}"
        assert anc_chk["hasSitesExplorer"] and anc_chk["siteCards"] > 0 and anc_chk["dualChips"] > 0 and anc_chk["hasExportJson"], f"Ancient sites explorer / dual-lineage missing: {anc_chk}"
        app.eval("document.querySelector('#anc-sites-explorer .anc-dual-chip')?.click()")
        time.sleep(0.2)
        dual_filter_txt = app.eval("document.getElementById('anc-active-filter')?.textContent || ''")
        assert "×" in dual_filter_txt, f"Dual-lineage chip did not set active filter badge: '{dual_filter_txt}'"
        app.eval("document.getElementById('anc-filter-reset').click()")
        time.sleep(0.15)
        if anc_chk["coburialCount"] > 0:
          before_title = app.eval("document.querySelector('#anc-detail h3')?.textContent || ''")
          app.eval("document.querySelector('#anc-detail .anc-coburial-chip')?.click()")
          time.sleep(0.25)
          after_title = app.eval("document.querySelector('#anc-detail h3')?.textContent || ''")
          assert after_title != before_title, "Co-burial chip click did not update #anc-detail!"
        app.eval("(() => { const s = document.getElementById('anc-filter-ydna'); s.value = 'R1b'; s.dispatchEvent(new Event('change', {bubbles:true})); })()")
        time.sleep(0.2)
        r1b_cnt = app.eval("document.getElementById('anc-count-label')?.textContent || ''")
        assert "0 /" not in r1b_cnt, f"R1b filter yielded 0 samples: {r1b_cnt}"
        app.eval("document.getElementById('anc-filter-reset').click()")
        time.sleep(0.2)
        app.eval("document.getElementById('anc-show-modern').click(); document.querySelector('.anc-era-btn[data-era-max=\"-3500\"]').click();")
        time.sleep(0.35)
        app.eval("document.querySelector('#anc-era-strip').scrollIntoView({block:'start'})")
        time.sleep(0.25)
        (VERIFY_DIR / "03b-ancient-hotspots.png").write_bytes(base64.b64decode(app.send("Page.captureScreenshot", {"format": "png"})["data"]))

        # Verify Cross-Tab filterByClade jump from Global -> Ancient Map
        app.eval("document.getElementById('tab-global').click();")
        time.sleep(0.25)
        app.eval("document.getElementById('geo-ancient-clade-btn')?.click();")
        time.sleep(0.35)
        clade_filter_txt = app.eval("document.getElementById('anc-active-filter')?.textContent || ''")
        assert "Clade:" in clade_filter_txt, f"Cross-tab filterByClade from Global->Ancient failed: '{clade_filter_txt}'"
        app.eval("document.getElementById('anc-filter-reset').click()")
        time.sleep(0.15)

        # Verify Bias Chart + 1.0x note + heatmap highlight on Global tab
        app.eval("document.getElementById('tab-global').click();")
        time.sleep(0.35)
        assert app.eval("document.querySelectorAll('#world-bias-chart svg rect').length >= 20"), "Bias chart empty!"
        app.eval("document.getElementById('mode-pop').click()")
        time.sleep(0.2)
        assert "1.0" in (app.eval("document.getElementById('geo-chart-sub')?.textContent || ''")), "1.0x note missing in pop mode!"
        assert app.eval("document.querySelectorAll('#world-heatmap-wrap .heatmap-col-active').length > 0"), "Heatmap active column highlight missing!"
        app.eval("document.querySelector('#world-bias-chart').scrollIntoView({block:'center'})")
        time.sleep(0.25)
        (VERIFY_DIR / "04b-global-bias.png").write_bytes(base64.b64decode(app.send("Page.captureScreenshot", {"format": "png"})["data"]))

        # Verify MRCA Compare (timeline, clickable step buttons) + Footer
        app.eval("document.getElementById('tab-compare').click(); window.scrollTo(0, 0);")
        time.sleep(0.35)
        mrca_chk = app.eval("""({
          hasTimeline: !!document.querySelector('.mrca-timeline'),
          stepBtns: document.querySelectorAll('.mrca-step-btn').length,
          hasCladePageLink: !!document.querySelector('.mrca-links a[href*="./clade/"]'),
        })""")
        assert mrca_chk["hasTimeline"] and mrca_chk["stepBtns"] > 0 and mrca_chk["hasCladePageLink"], f"MRCA upgrades missing: {mrca_chk}"
        app.eval("window.scrollTo(0, document.body.scrollHeight);")
        time.sleep(0.3)
        (VERIFY_DIR / "05b-compare-footer.png").write_bytes(base64.b64decode(app.send("Page.captureScreenshot", {"format": "png"})["data"]))

        # Soft Dusk across all 5 tabs
        app.eval("window.scrollTo(0, 0); document.documentElement.setAttribute('data-theme','dusk');")
        for tid, name in tabs:
            app.eval(f"document.getElementById('{tid}').click()")
            time.sleep(0.35)
            if tid in ("tab-phylo", "tab-compare", "tab-ancient"):
                (VERIFY_DIR / f"06-{name.split('-')[1]}-dusk.png").write_bytes(base64.b64decode(app.send("Page.captureScreenshot", {"format": "png"})["data"]))

        # Mobile 390px overflow check across ALL 5 tabs
        app.eval("document.documentElement.removeAttribute('data-theme');")
        app.send("Emulation.setDeviceMetricsOverride", {"width": 390, "height": 844, "deviceScaleFactor": 1, "mobile": True})
        time.sleep(0.35)
        for tid, name in tabs:
            app.eval(f"document.getElementById('{tid}').click()")
            time.sleep(0.45)
            ov = app.eval("document.documentElement.scrollWidth - window.innerWidth")
            print(f"Mobile 390px {tid} overflow: {ov}px")
            assert ov <= 2, f"Mobile overflow too large on {tid}: {ov}px"
            if tid in ("tab-ltt", "tab-compare"):
                (VERIFY_DIR / f"07-mobile-{name.split('-')[1]}.png").write_bytes(base64.b64decode(app.send("Page.captureScreenshot", {"format": "png"})["data"]))

        print(f"App JS/Console/HTTP errors: {app.errors}")
        assert not app.errors, f"JS/Console/HTTP errors: {app.errors}"
        app.close()

        # 2b. Deep-link & concurrent ensureAncient regression (?tab=ancient&sample=Paglicci133 -> U8c -> U)
        dl = Cdp(cdp_base, "about:blank")
        dl.send("Runtime.enable")
        dl.send("Log.enable")
        dl.send("Network.enable")
        dl.send("Page.enable")
        dl.send("Emulation.setDeviceMetricsOverride", {"width": 1280, "height": 900, "deviceScaleFactor": 1, "mobile": False})
        dl.send("Page.navigate", {"url": f"{url_base}/?tab=ancient&sample=Paglicci133"})
        assert wait_for(dl, "document.body?.dataset?.atlasReady === 'true' && (document.querySelector('#anc-detail h3')?.textContent || '').includes('Paglicci 133')"), "Paglicci133 deep-link did not hydrate"
        time.sleep(0.35)
        svg_count = dl.eval("document.querySelectorAll('#anc-map svg').length")
        assert svg_count == 1, f"Expected exactly 1 SVG in #anc-map, got {svg_count}"
        dl.eval("document.querySelector('[data-anc-action=\"card\"]')?.click()")
        time.sleep(0.2)
        card_title = dl.eval("document.getElementById('cc-title')?.textContent || ''")
        assert card_title.startswith("U ") or card_title == "U", f"Open Clade Card on U8c resolved to '{card_title}' instead of U"
        dl.eval("document.querySelector('[data-cc=\"close\"]')?.click()")
        time.sleep(0.15)
        dl.eval("document.querySelector('[data-anc-action=\"tree\"]')?.click()")
        time.sleep(0.25)
        tree_clade = (dl.eval("document.querySelector('#phylo-detail h3')?.textContent || ''") or "").strip()
        assert tree_clade == "U", f"Zoom in Tree on U8c resolved to '{tree_clade}' instead of U"
        dl.eval("document.getElementById('tab-ancient').click()")
        time.sleep(0.2)
        dl.eval("document.querySelector('[data-anc-action=\"compare\"]')?.click()")
        time.sleep(0.25)
        cmp_a = dl.eval("document.getElementById('mrca-input-a')?.value || ''")
        assert cmp_a == "U", f"Compare MRCA on U8c resolved to '{cmp_a}' instead of U"
        assert dl.eval("!!document.querySelector('.mrca-hero-card')"), "MRCA hero card missing after Paglicci133 Compare!"
        print(f"Paglicci133 deep-link & U8c->U fallback check passed | svg_count={svg_count} | Errors: {dl.errors}")
        assert not dl.errors, f"Deep-link regression errors: {dl.errors}"
        dl.close()

        # 3. Static /clade/ A-Z Directory & flagship /clade/<slug>/ 3-SVG dossier checks
        for route, label in [("/clade/", "clade-dir"), ("/clade/H/", "clade-H"), ("/clade/U5/", "clade-U5"), ("/clade/U5b1d1a5/", "clade-U5b1d1a5")]:
            cp = Cdp(cdp_base, f"{url_base}{route}")
            cp.send("Runtime.enable")
            cp.send("Log.enable")
            cp.send("Network.enable")
            cp.send("Emulation.setDeviceMetricsOverride", {"width": 1280, "height": 900, "deviceScaleFactor": 1, "mobile": False})
            assert wait_for(cp, "document.readyState === 'complete'"), f"{route} did not load"
            time.sleep(0.3)
            if route == "/clade/H/":
                assert cp.eval("document.querySelectorAll('.chip-warn').length > 0"), "Expected .chip-warn on /clade/H/"
            if route in ("/clade/H/", "/clade/U5/"):
                svg_n = cp.eval("document.querySelectorAll('main svg').length")
                assert svg_n >= 3, f"Expected >= 3 inline SVGs on {route}, got {svg_n}"
            if route == "/clade/":
                assert cp.eval("document.querySelectorAll('#grid .ranked-card').length >= 200"), "Directory ranked cards missing!"
            # Dusk toggle check
            cp.eval("document.getElementById('dusk-btn')?.click()")
            time.sleep(0.15)
            assert cp.eval("document.documentElement.getAttribute('data-theme') === 'dusk'"), f"Dusk toggle failed on {route}"
            if route in ("/clade/", "/clade/H/"):
                (VERIFY_DIR / f"08-{label}-dusk.png").write_bytes(base64.b64decode(cp.send("Page.captureScreenshot", {"format": "png"})["data"]))
            cp.eval("document.getElementById('dusk-btn')?.click()")
            # Mobile 390px check
            cp.send("Emulation.setDeviceMetricsOverride", {"width": 390, "height": 844, "deviceScaleFactor": 1, "mobile": True})
            time.sleep(0.25)
            cov = cp.eval("document.documentElement.scrollWidth - window.innerWidth")
            print(f"Static {route} mobile 390px overflow: {cov}px | Errors: {cp.errors}")
            assert cov <= 2, f"Static {route} mobile overflow: {cov}px"
            assert not cp.errors, f"Static {route} errors: {cp.errors}"
            cp.close()
        completed = True
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()
        httpd.shutdown()
        shutil.rmtree(user_dir, ignore_errors=True)
    if not completed:
        print("ERROR: Verification did not complete!", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
