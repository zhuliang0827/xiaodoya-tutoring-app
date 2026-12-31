#!/usr/bin/env python3
"""小豆芽 · 更新进度弹窗 + 横屏双栏端到端冒烟
自带两个本地静态服务（CORS 允许跨端口），无需提前起服务：
  python3 scripts/test/e2e-hot-ui.playwright.py
环境变量 CHROME_PATH 可指定 chromium。
覆盖：
  A. 更新弹窗：锁定不可误关、带进度条、下载中进度变化、完成后自动重载、重载后 toast「已更新到 vX」
  B. 横屏（1280×800 触屏）：today / textbook / wrong / report 双栏并排；竖屏（390×844）保持单栏
"""
import functools, http.server, json, os, re, shutil, socketserver, subprocess, sys, tempfile, threading, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
APP = os.path.join(ROOT, "app")
EXE = os.environ.get("CHROME_PATH") or None
VERSION = "4.0.1"


class CORSHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *a):
        pass


class SlowBundleHandler(CORSHandler):
    """每个 /v/ 文件延迟 30ms，让下载阶段足够长以观察进度条中间值"""
    def do_GET(self):
        if "/v/" in self.path:
            time.sleep(0.03)
        return super().do_GET()


class ReuseServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def serve(directory, port, slow=False):
    handler = functools.partial(SlowBundleHandler if slow else CORSHandler, directory=directory)
    httpd = ReuseServer(("127.0.0.1", port), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def new_child(page):
    page.wait_for_timeout(300)
    page.fill("#child-name", "朵朵")
    page.click('[data-grade="3"]')
    page.click("#onboard-form button[type=submit]")
    page.wait_for_timeout(400)
    assert page.evaluate("location.hash") == "#/today"


def cols_side_by_side(page, sel):
    boxes = page.evaluate(
        "(function(){var el=document.querySelector('%s'); if(!el) return null;"
        "return Array.prototype.map.call(el.children, function(c){var r=c.getBoundingClientRect();"
        "return {x:r.x, y:r.y, w:r.width, h:r.height};});})()" % sel)
    assert boxes and len(boxes) == 2, "%s 未渲染两列: %r" % (sel, boxes)
    a, b = boxes
    assert a["w"] > 100 and b["w"] > 100, "列宽异常: %r" % boxes
    assert a["x"] + a["w"] <= b["x"] + 1, "两列未并排: %r" % boxes
    assert abs(a["y"] - b["y"]) <= 6, "两列顶部未对齐: %r" % boxes


def check_update_dialog(b, errors):
    tmp = tempfile.mkdtemp(prefix="xdy-hot-ui-")
    upd = os.path.join(tmp, "upd")
    srv_upd = None
    try:
        r = subprocess.run(
            ["node", os.path.join(ROOT, "scripts/publish-hot.mjs"), "--version", VERSION, "--note", "hot ui test", "--out", upd],
            cwd=ROOT, capture_output=True, text=True)
        assert r.returncode == 0, "publish-hot failed: " + r.stdout + r.stderr
        hot_json = json.load(open(os.path.join(upd, "hot.json"), encoding="utf-8"))
        assert hot_json["version"] == VERSION

        srv_app = serve(APP, 8918)
        srv_upd = serve(upd, 8919, slow=True)

        ctx = b.new_context(viewport={"width": 390, "height": 844}, has_touch=True)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
        page.on("console", lambda m: errors.append("console.error: " + m.text) if m.type == "error" else None)

        # 不带 ?upd 进入（本机不自动检查），先建档进入 today
        page.goto("http://127.0.0.1:8918/index.html", wait_until="load")
        new_child(page)

        # 带 ?upd 重新打开：自动检查 → 弹出锁定进度框 → 下载 → 自动重载
        page.goto("http://127.0.0.1:8918/index.html?upd=http://127.0.0.1:8919/#/today", wait_until="load")
        page.wait_for_function("window.__XDY_READY === true", timeout=10000)
        assert page.evaluate("location.hash") == "#/today"

        seen_titles, seen_pct, seen_msgs, locked_ok, overlay_ok = [], [], [], False, False
        deadline = time.time() + 20
        while time.time() < deadline:
            try:
                snap = page.evaluate(
                    "(function(){var box=document.getElementById('sheet'); if(!box||!box.querySelector('.upd-track')) return null;"
                    "var track=box.querySelector('.upd-track'); var fill=box.querySelector('.upd-fill');"
                    "return {title:(box.querySelector('.sheet-title')||{}).textContent||'',"
                    " pct:parseInt(track.getAttribute('aria-valuenow')||'-1',10),"
                    " msg:(box.querySelector('.upd-msg')||{}).textContent||'',"
                    " width:(fill&&fill.style.width)||'',"
                    " close:box.querySelectorAll('[data-close]').length,"
                    " visible:track.getBoundingClientRect().height>0};})()")
            except Exception:
                snap = None  # 自动重载瞬间执行上下文被销毁，下一轮再查
            if snap:
                if snap["title"] and snap["title"] not in seen_titles:
                    seen_titles.append(snap["title"])
                if snap["pct"] not in seen_pct:
                    seen_pct.append(snap["pct"])
                if snap["msg"] and snap["title"] == "正在下载更新" and snap["msg"] not in seen_msgs:
                    seen_msgs.append(snap["msg"])
                if snap["close"] == 0 and snap["visible"]:
                    locked_ok = True
                if not overlay_ok and locked_ok and "正在下载更新" in seen_titles:
                    # 点遮罩不应关闭
                    page.mouse.click(4, 4)
                    page.wait_for_timeout(80)
                    overlay_ok = page.evaluate("document.getElementById('overlay').classList.contains('open')")
            try:
                booted = page.evaluate("window.XDY_BOOT && XDY_BOOT.source === 'hot' && XDY_BOOT.activeVersion === '%s'" % VERSION)
            except Exception:
                booted = False  # 自动重载瞬间执行上下文被销毁，下一轮再查
            if booted:
                break
            page.wait_for_timeout(60)

        assert seen_titles, "更新弹窗未出现"
        assert locked_ok, "更新弹窗应锁定（无关闭按钮且进度条可见）: %r" % seen_titles
        assert overlay_ok, "点击遮罩不应关闭更新弹窗"
        mid = [p for p in seen_pct if 0 < p < 100]
        assert mid, "未观察到进度中间值（0<p<100），实际: %r" % seen_pct
        assert max(seen_pct) >= 100 or "更新完成" in seen_titles, "未到达 100%%: %r %r" % (seen_pct, seen_titles)
        assert "正在下载更新" in seen_titles, "未出现下载阶段标题: %r" % seen_titles
        assert "更新完成" in seen_titles, "未出现完成阶段标题: %r" % seen_titles
        assert any(re.match(r"^已下载 \d+%$", m) for m in seen_msgs), "下载阶段未显示百分比文案: %r" % seen_msgs

        page.wait_for_function(
            "window.XDY_BOOT && XDY_BOOT.source === 'hot' && XDY_BOOT.activeVersion === '%s'" % VERSION, timeout=15000)
        page.wait_for_function("window.__XDY_READY === true", timeout=10000)
        assert page.evaluate("location.hash") == "#/today"

        # 重载后约 3s 弹 toast 已更新到 vX
        page.wait_for_function(
            "document.querySelector('.toast') && /已更新到 v%s/.test(document.querySelector('.toast').textContent)" % VERSION,
            timeout=6000)
        left = page.evaluate("localStorage.getItem('xiaodoya:v3:hotlast')")
        assert left is None, "hotlast 标记应已清除: %r" % left
        ctx.close()
        srv_app.shutdown()
        srv_upd.shutdown()
        srv_upd = None
        print("  A. 更新弹窗进度 OK:", seen_titles, seen_pct, seen_msgs)
    finally:
        if srv_upd is not None:
            srv_upd.shutdown()
        shutil.rmtree(tmp, ignore_errors=True)


def check_dual_column(b, errors, width, height, wide):
    srv = serve(APP, 8920 if wide else 8921)
    try:
        ctx = b.new_context(viewport={"width": width, "height": height}, has_touch=True, is_mobile=True)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
        page.on("console", lambda m: errors.append("console.error: " + m.text) if m.type == "error" else None)
        page.goto("http://127.0.0.1:%d/index.html" % (8920 if wide else 8921), wait_until="load")
        new_child(page)
        assert page.evaluate("XDY.isWide()") is wide, "isWide 应为 %r (%dx%d)" % (wide, width, height)
        assert page.locator(".content").get_attribute("data-page") == "today"

        if not wide:
            for tab in ["today", "textbook", "wrong", "report"]:
                page.click('[data-tab="%s"]' % tab)
                page.wait_for_timeout(250)
                assert page.locator(".cols2").count() == 0, "竖屏不应出现双栏: " + tab
                assert page.locator(".content").get_attribute("data-page") == tab
            ctx.close()
            print("  B. 竖屏单栏 OK (%dx%d)" % (width, height))
            return

        # 今天
        cols_side_by_side(page, ".cols2.today-grid")
        assert page.locator(".cols2.today-grid .plan-row").count() >= 3

        # 教材：左侧单元列表 + 右侧详情，点击切换
        page.click('[data-tab="textbook"]')
        page.wait_for_timeout(300)
        assert page.locator(".content").get_attribute("data-page") == "textbook"
        cols_side_by_side(page, ".cols2.book-grid")
        picks = page.locator(".unit-pick")
        assert picks.count() >= 2, "横屏教材左侧单元数不足"
        assert page.locator(".unit-detail").count() == 1
        target_title = picks.nth(1).locator(".unit-title").inner_text()
        picks.nth(1).click()
        page.wait_for_timeout(250)
        assert page.locator(".unit-detail .unit-title").first.inner_text() == target_title
        assert "active" in (picks.nth(1).get_attribute("class") or "")

        # 错题：有错题时双栏
        page.evaluate("XDY.go('wrong')")
        page.wait_for_timeout(250)
        assert page.locator(".content").get_attribute("data-page") == "wrong"
        if page.locator(".wrong-card").count() > 0:
            cols_side_by_side(page, ".cols2.wrong-grid")

        # 报告
        page.evaluate("XDY.go('report')")
        page.wait_for_timeout(250)
        assert page.locator(".content").get_attribute("data-page") == "report"
        cols_side_by_side(page, ".cols2.report-grid")
        assert page.locator(".kpi-value").count() == 2
        assert page.locator("#goto-exam").count() == 1

        ctx.close()
        print("  B. 横屏双栏 OK (%dx%d)" % (width, height))
    finally:
        srv.shutdown()


def main():
    errors = []
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=EXE) if EXE else p.chromium.launch()
        check_update_dialog(b, errors)
        check_dual_column(b, errors, 1280, 800, True)
        check_dual_column(b, errors, 390, 844, False)
        b.close()
    assert not errors, "errors: %r" % errors
    print("E2E-HOT-UI OK; errors: none")


if __name__ == "__main__":
    main()
