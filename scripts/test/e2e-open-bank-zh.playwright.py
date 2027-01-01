#!/usr/bin/env python3
"""小豆芽 · 语文开放题库端到端冒烟（阅读理解选择/开放题 + 习作要求/评分标准/范文）
自带本地静态服务（随机端口），无需提前起 http.server。
用法：python3 scripts/test/e2e-open-bank-zh.playwright.py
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
        page.fill("#child-name", "小满"); page.click('[data-grade="5"]'); page.click('#onboard-form button[type=submit]')
        page.wait_for_timeout(400)

        # 数据集自检（页面上下文）
        info = json.loads(page.evaluate("""(()=>{const P=XDY_EXTRA_PACKS; const r=P.chinese_reading, w=P.chinese_writing; return JSON.stringify({
          reading:r.length, writing:w.length,
          choice:r.filter(q=>q.type==='choice').length, open:r.filter(q=>q.type==='open').length,
          original:r.filter(q=>q.sourceType==='original').length, pd:r.filter(q=>q.sourceType==='public_domain').length,
          passages:new Set(r.map(q=>q.passageId)).size,
          rLic:r.every(q=>q.source&&q.license&&(q.sourceType==='original'?q.source==='小豆芽原创'&&q.sourceUrl==='':q.sourceUrl.indexOf('https://ctext.org/')===0)),
          wLic:w.every(q=>q.source==='小豆芽原创'&&q.sourceUrl===''&&q.license.indexOf('原创')===0),
          wFull:w.every(q=>q.title&&q.prompt&&q.requirements&&q.rubric&&q.sample&&q.explain&&q.ref===q.sample)
        });})()"""))
        assert info == {"reading": 56, "writing": 12, "choice": 30, "open": 26, "original": 28, "pd": 28,
                        "passages": 15, "rLic": True, "wLic": True, "wFull": True}, info

        # 固定抽题：阅读选择 cr037 + 阅读开放 cr039 + 习作 cw09（均为五年级）
        page.evaluate("""()=>{
          const pick=(pack,id)=>XDY.extra.packQuestions(pack).find(q=>q.id==='extra:'+id);
          XDY.extra.pickExtra=function(){ return [pick('chinese_reading','cr037'), pick('chinese_reading','cr039'), pick('chinese_writing','cw09')]; };
        }""")
        page.evaluate("location.hash='#/practice/extra'"); page.wait_for_timeout(500)

        # 第 1 题：小古文阅读选择题（守株待兔之后的《自相矛盾》，答案 A）
        assert page.locator(".q-passage-wrap").count() == 1, "reading passage missing"
        assert "自相矛盾" in page.locator(".q-passage-title").inner_text(), page.locator(".q-passage-title").inner_text()
        ptxt = page.locator(".q-passage").inner_text()
        assert "楚人有鬻盾与矛者" in ptxt and "【注释】" in ptxt, ptxt[:80]
        card = page.locator(".q-card").inner_text()
        assert "选择题" in card and "阅读理解" in page.locator("body").inner_text(), card
        assert "誉" in page.locator(".q-prompt").inner_text()
        shot(page, "53-zh-reading-choice")
        page.click('[data-choice="A"]'); page.wait_for_timeout(250)
        fb = page.locator(".feedback").inner_text()
        assert "答对了" in fb and "夸耀" in fb, fb
        shot(page, "54-zh-reading-choice-feedback")
        page.click("#next-q"); page.wait_for_timeout(300)

        # 第 2 题：小古文阅读开放题（提交家长 + 展示参考答案）
        assert page.locator(".q-passage-wrap").count() == 1, "passage missing on open question"
        assert "开放题" in page.locator(".q-card").inner_text()
        assert "现代汉语" in page.locator(".q-prompt").inner_text()
        assert page.locator(".fb-ref").count() == 0, "未提交前不应显示参考答案"
        page.fill("#open-ans", "用你的矛去刺你的盾，会怎么样呢？")
        page.click("#confirm-open"); page.wait_for_timeout(250)
        fb = page.locator(".feedback").inner_text()
        assert "已提交给家长批阅" in fb, fb
        ref = page.locator(".fb-ref").inner_text()
        assert "参考答案" in ref and "用你的矛去刺你的盾" in ref, ref
        assert "白话" in fb or "示例" in ref or "译文" in fb, fb
        pending = page.evaluate("(()=>{const c=XDY.children.current(); return XDY.open.pendingCount(c.id);})()")
        assert pending == 1, pending
        shot(page, "55-zh-reading-open-submitted")
        page.click("#next-q"); page.wait_for_timeout(300)

        # 第 3 题：习作（要求 + 评分标准 + 加大输入框 + 提交后展示范文，保留超 500 字）
        card = page.locator(".q-card").inner_text()
        assert "习作" in card, card
        assert "习作要求" in card and "①" in card and "\n②" in card, card
        assert "评分标准" in card and "★" in card, card
        assert page.locator(".q-req-box").count() == 1 and page.locator(".q-rubric").count() == 1
        assert page.locator("#open-ans").get_attribute("rows") == "10"
        shot(page, "56-zh-writing-question")
        essay = "老师上课时会手舞足蹈，像一只快乐的大鸟。" * 30  # 约 600 字
        page.fill("#open-ans", essay)
        page.click("#confirm-open"); page.wait_for_timeout(250)
        fb = page.locator(".feedback").inner_text()
        assert "已提交给家长批阅" in fb and "范文参考" in fb, fb[:120]
        ref = page.locator(".fb-ref").inner_text()
        assert "范文参考" in ref and len(ref) > 200, len(ref)
        stored = page.evaluate("(()=>{const c=XDY.children.current(); const l=XDY.open.list(c.id,'pending'); return {n:XDY.open.pendingCount(c.id), len:l[0].text.length, refLen:l[0].ref.length};})()")
        assert stored["n"] == 2 and stored["len"] == len(essay), stored
        assert stored["refLen"] > 350, stored
        shot(page, "57-zh-writing-submitted")

        b.close()
    srv.shutdown()
    if errors:
        print("ERRORS:", errors)
        sys.exit(1)
    print("e2e-open-bank-zh OK: 56 chinese reading (original + public domain classics) + 12 writing rendered & submitted")


if __name__ == "__main__":
    main()
