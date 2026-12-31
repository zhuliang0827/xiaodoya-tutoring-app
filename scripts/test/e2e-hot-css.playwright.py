#!/usr/bin/env python3
"""小豆芽 · 热更新 CSS 端到端冒烟（热更包携带 styles/tokens.css，app.js 注入 <style> 覆盖）
自带两个本地静态服务（CORS 允许跨端口），无需提前起服务：
  python3 scripts/test/e2e-hot-css.playwright.py
环境变量 CHROME_PATH 可指定 chromium。
"""
import functools, hashlib, http.server, json, os, shutil, socketserver, subprocess, sys, tempfile, threading, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
APP = os.path.join(ROOT, "app")
EXE = os.environ.get("CHROME_PATH") or None
MARKER = "xdy-hot-marker"
VERSION = "4.0.1"

class CORSHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()
    def log_message(self, *a):
        pass

class ReuseServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True

def serve(directory, port):
    handler = functools.partial(CORSHandler, directory=directory)
    httpd = ReuseServer(("127.0.0.1", port), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd

def main():
    tmp = tempfile.mkdtemp(prefix="xdy-hot-css-")
    upd = os.path.join(tmp, "upd")
    try:
        r = subprocess.run(
            ["node", os.path.join(ROOT, "scripts/publish-hot.mjs"), "--version", VERSION, "--note", "hot css test", "--out", upd],
            cwd=ROOT, capture_output=True, text=True)
        assert r.returncode == 0, "publish-hot failed: " + r.stdout + r.stderr
        hot_json = json.load(open(os.path.join(upd, "hot.json"), encoding="utf-8"))
        assert "styles/tokens.css" in hot_json["files"], "hot.json 缺少 styles/tokens.css"

        # 在热更包的 CSS 末尾加一条标记规则，并同步 sha256/size
        css_path = os.path.join(upd, "v", VERSION, "styles/tokens.css")
        with open(css_path, "a", encoding="utf-8") as f:
            f.write("\n:root { --%s: 42px; }\n" % MARKER)
        buf = open(css_path, "rb").read()
        hot_json["files"]["styles/tokens.css"] = {"sha256": hashlib.sha256(buf).hexdigest(), "size": len(buf)}
        with open(os.path.join(upd, "hot.json"), "w", encoding="utf-8") as f:
            json.dump(hot_json, f)

        app_srv = serve(APP, 8908)
        upd_srv = serve(upd, 8909)
        errors = []
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=EXE) if EXE else p.chromium.launch()
            ctx = b.new_context(viewport={"width": 390, "height": 844})
            page = ctx.new_page()
            page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
            page.on("console", lambda m: errors.append("console.error: " + m.text) if m.type == "error" else None)
            page.goto("http://127.0.0.1:8908/index.html?upd=http://127.0.0.1:8909/")
            # 首次启动停在 onboarding 页不自动重载（避免打断建档）；轮询等热更包写入 IndexedDB 后手动刷新
            # （wait_for_function 不等待 Promise，这里用 evaluate 显式 await）
            deadline = time.time() + 30
            stored = False
            while time.time() < deadline:
                if page.evaluate("XDY_HOT.get().then(function (r) { return !!(r && r.version === '%s'); })" % VERSION):
                    stored = True
                    break
                page.wait_for_timeout(250)
            assert stored, "热更包未写入 IndexedDB"
            page.reload()
            page.wait_for_function(
                "window.XDY_BOOT && XDY_BOOT.source === 'hot' && XDY_BOOT.activeVersion === '%s'" % VERSION,
                timeout=30000)
            page.wait_for_function("window.__XDY_READY === true", timeout=10000)
            info = json.loads(page.evaluate(
                "JSON.stringify({src: XDY_BOOT.source, ver: XDY_BOOT.activeVersion,"
                " hotCss: !!document.getElementById('xdy-hot-css'),"
                " linkOff: !!document.querySelector('link[rel=\"stylesheet\"][href$=\"styles/tokens.css\"]') && document.querySelector('link[rel=\"stylesheet\"][href$=\"styles/tokens.css\"]').disabled,"
                " marker: getComputedStyle(document.documentElement).getPropertyValue('--%s').trim()})" % MARKER))
            assert info["src"] == "hot", info
            assert info["hotCss"] is True, "未注入 #xdy-hot-css: %r" % info
            assert info["linkOff"] is True, "未停用 APK 内置样式 link: %r" % info
            assert info["marker"] == "42px", "热更样式未生效: %r" % info
            # 再刷新一次：应从 IndexedDB 直接以热更模式启动，标记仍在
            page.reload()
            page.wait_for_function("window.XDY_BOOT && XDY_BOOT.source === 'hot'", timeout=10000)
            page.wait_for_function("window.__XDY_READY === true", timeout=10000)
            m2 = page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--%s').trim()" % MARKER)
            assert m2 == "42px", "刷新后热更样式丢失: %r" % m2
            b.close()
        app_srv.shutdown(); upd_srv.shutdown()
        assert not errors, "errors: %r" % errors
        print("E2E-HOT-CSS OK; hot version %s, errors: none" % VERSION)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

if __name__ == "__main__":
    main()
