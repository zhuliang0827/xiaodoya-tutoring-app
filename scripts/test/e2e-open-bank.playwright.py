#!/usr/bin/env python3
"""小豆芽 · 开放题库端到端冒烟（数学应用题 numeric 判题 + 英语阅读理解短文/开放题提交家长）
自带本地静态服务（随机端口），无需提前起 http.server。
用法：python3 scripts/test/e2e-open-bank.playwright.py
环境变量 CHROME_PATH 可指定 chromium。
"""
import functools, http.server, json, os, socketserver, sys, threading
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
APP = os.path.join(ROOT, "app")
EXE = os.environ.get("CHROME_PATH") or None
errors = []


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve():
    h = functools.partial(QuietHandler, directory=APP)
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), h)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, srv.server_address[1]


def shot(page, name):
    try:
        os.makedirs("/tmp/xdy-shots", exist_ok=True)
        page.screenshot(path="/tmp/xdy-shots/" + name + ".png")
    except Exception:
        pass


def main():
    srv, port = serve()
    url = "http://127.0.0.1:%d/index.html" % port
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=EXE) if EXE else p.chromium.launch()
        ctx = b.new_context(viewport={"width": 390, "height": 844})
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
        page.on("console", lambda m: errors.append("console.error: " + m.text) if m.type == "error" else None)
        page.goto(url, wait_until="load"); page.wait_for_timeout(400)
        page.fill("#child-name", "朵朵"); page.click('[data-grade="6"]'); page.click('#onboard-form button[type=submit]')
        page.wait_for_timeout(400)

        # 数据集自检（页面上下文）
        info = json.loads(page.evaluate("""(()=>{const P=XDY_EXTRA_PACKS; return JSON.stringify({
          math:P.math.length, reading:P.english_reading.length, cn:P.chinese.length, en:P.english.length,
          mathLic:P.math.every(q=>q.license==='MIT'&&q.source&&q.sourceUrl),
          readLic:P.english_reading.every(q=>q.license==='CC BY 4.0'&&q.source&&q.sourceUrl)
        });})()"""))
        assert info == {"math": 60, "reading": 12, "cn": 150, "en": 150, "mathLic": True, "readLic": True}, info

        # 固定抽题：1 道数学应用题 + 1 道英语阅读理解，验证渲染与判题
        page.evaluate("""()=>{
          const mm=XDY.extra.packQuestions('math').find(q=>q.id==='extra:mw042');
          const rd=XDY.extra.packQuestions('english_reading').find(q=>q.id==='extra:read001');
          XDY.extra.pickExtra=function(){ return [mm, rd]; };
        }""")
        page.evaluate("location.hash='#/practice/extra'"); page.wait_for_timeout(500)

        # 第 1 题：数学应用题（numeric，答案 14）
        assert page.locator(".q-passage-wrap").count() == 0, "math question should not render passage"
        prompt = page.locator(".q-prompt").inner_text()
        assert "杆子" in prompt, prompt
        assert "填空题" in page.locator(".q-card").inner_text(), page.locator(".q-card").inner_text()
        shot(page, "49-open-math-word")
        for d in "14":
            page.click('[data-key="%s"]' % d)
        page.click("#confirm-num"); page.wait_for_timeout(200)
        fb = page.locator(".feedback").inner_text()
        assert "答对了" in fb, fb
        assert "20 - 6 = 14" in fb or "14米" in fb, fb
        shot(page, "50-open-math-feedback")
        page.click("#next-q"); page.wait_for_timeout(300)

        # 第 2 题：英语阅读理解（短文 + open 开放题提交家长）
        assert page.locator(".q-passage-wrap").count() == 1, "reading passage missing"
        ptxt = page.locator(".q-passage").inner_text()
        assert "Momotaro" in page.locator(".q-passage-title").inner_text() or "Momotaro" in ptxt or "Long, long ago" in ptxt, ptxt[:80]
        assert len(ptxt) > 100, "passage too short"
        assert page.locator(".q-prompt").inner_text().strip() == "What hard work did the man do to earn his daily rice?"
        shot(page, "51-open-reading-passage")
        page.fill("#open-ans", "cut grass for the farmers around")
        page.click("#confirm-open"); page.wait_for_timeout(250)
        assert "已提交给家长批阅" in page.locator(".feedback").inner_text()
        pending = page.evaluate("(()=>{const c=XDY.children.current(); return XDY.open.pendingCount(c.id);})()")
        assert pending == 1, pending
        shot(page, "52-open-reading-submitted")

        b.close()
    srv.shutdown()
    if errors:
        print("ERRORS:", errors)
        sys.exit(1)
    print("e2e-open-bank OK: 60 math (MIT) + 12 english reading (CC BY 4.0) rendered & answered")


if __name__ == "__main__":
    main()
