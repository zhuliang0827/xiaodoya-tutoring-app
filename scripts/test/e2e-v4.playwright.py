#!/usr/bin/env python3
"""小豆芽 · V4.0 端到端冒烟（课外拓展 / 周考 / 家长中心 / 分册懒加载 / 今日计划）
用法：python3 -m http.server 8898 --bind 127.0.0.1（在 app/ 下）；python3 scripts/test/e2e-v4.playwright.py [URL]
环境变量 CHROME_PATH 可指定 chromium。
"""
import json, os, re, sys
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8898/index.html"
EXE = os.environ.get("CHROME_PATH") or None
errors = []

def gate_answer(page):
    text = page.locator(".sheet [aria-label='验证题']").inner_text()
    m = re.match(r"\s*(\d+)\s*×\s*(\d+)\s*−\s*(\d+)\s*=", text)
    assert m, "gate text: " + text
    ans = int(m.group(1)) * int(m.group(2)) - int(m.group(3))
    page.fill("#gate-ans", str(ans))
    page.click('[data-act="gate-ok"]')
    page.wait_for_timeout(250)

def state(page):
    return json.loads(page.evaluate(
        "(()=>{const s=XDY.view.practice; if(!s) return JSON.stringify(null);"
        "const q=s.questions&&s.questions[s.idx]?s.questions[s.idx].q:null;"
        "return JSON.stringify({state:s.state, idx:s.idx, mode:s.mode, type:q?q.type:null, answer:q?q.answer:null, keys:q&&q.choices?q.choices.map(c=>c.key):null});})()"
    ))

def answer_one(page):
    st = state(page)
    if st is None or st["state"] == "result":
        return False
    if st["state"] == "checked":
        page.click("#next-q"); page.wait_for_timeout(150); return True
    t, ans = st["type"], st["answer"]
    if t in ("choice", "true_false"):
        if t == "true_false":
            ans = "对" if ans in ("对", "true", True, "T", "✓") else "错"
        sel = '[data-choice="%s"]' % ans
        if page.locator(sel).count() == 0:
            sel = ".choices .choice"
        page.locator(sel).first.click(); page.wait_for_timeout(150)
    elif t == "numeric":
        for ch in str(ans):
            page.click('[data-key="%s"]' % ch)
        page.click("#confirm-num"); page.wait_for_timeout(150)
    elif t == "text":
        page.fill("#text-ans", str(ans)); page.click("#confirm-text"); page.wait_for_timeout(150)
    elif t == "open":
        page.fill("#open-ans", "我的想法是先看清题意再列式。"); page.click("#confirm-open"); page.wait_for_timeout(150)
    else:
        if page.locator(".choices .choice").count():
            page.locator(".choices .choice").first.click()
        else:
            page.click('[data-key="1"]'); page.click("#confirm-num")
        page.wait_for_timeout(150)
    # 若仍需点下一题（未自动进入 checked）
    if state(page) and state(page)["state"] == "answering":
        return True
    if page.locator("#next-q").count() and state(page) and state(page)["state"] == "checked":
        page.click("#next-q"); page.wait_for_timeout(150)
    return True

def run_practice(page, limit=40):
    for _ in range(limit):
        st = state(page)
        if st is None or st["state"] == "result":
            break
        answer_one(page)
    assert page.locator(".result-score").count() == 1, "未进入结果页"

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=EXE) if EXE else p.chromium.launch()
    ctx = b.new_context(viewport={"width": 390, "height": 844})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    page.on("console", lambda m: errors.append("console.error: " + m.text) if m.type == "error" else None)

    page.goto(URL, wait_until="load"); page.wait_for_timeout(400)
    page.fill("#child-name", "朵朵"); page.click('[data-grade="3"]'); page.click('#onboard-form button[type=submit]')
    page.wait_for_timeout(400)
    assert page.evaluate("location.hash") == "#/today"

    # 今日计划卡：含课外拓展入口
    assert page.locator(".plan-row").count() >= 3
    assert page.locator('[data-plan="extra"]').count() == 1

    # 课外拓展：10 题
    page.click('[data-plan="extra"]'); page.wait_for_timeout(400)
    assert page.evaluate("location.hash").startswith("#/practice")
    st = state(page)
    assert st and st["mode"] == "extra" and len(json.loads(page.evaluate("JSON.stringify(XDY.view.practice.questions.map(x=>x.q.id))"))) == 10
    run_practice(page)
    page.click("#finish-btn"); page.wait_for_timeout(300)

    # 教材（懒加载：不应加载全部 32 册）
    page.click('[data-tab="textbook"]'); page.wait_for_timeout(800)
    assert page.locator(".unit").count() > 0
    vols = page.evaluate("performance.getEntriesByType('resource').map(e=>e.name).filter(n=>n.indexOf('/data/sync/vol/')>=0)")
    assert 1 <= len(vols) < 32, "应只按需加载部分册次，实际 %d" % len(vols)
    # 年级册次有占位或已加载
    page.click('[data-tab="today"]'); page.wait_for_timeout(200)

    # 周考：15 题
    page.evaluate("location.hash = '#/exam'"); page.wait_for_timeout(400)
    assert page.locator("[data-exam-card='week']").count() == 1
    assert page.locator("[data-exam-card='month']").count() == 1
    page.click("[data-exam-act='start'][data-exam-type='week']"); page.wait_for_timeout(400)
    st = state(page)
    assert st and st["mode"] == "exam", "未进入考核模式"
    n = page.evaluate("XDY.view.practice.questions.length")
    assert n == 15, "周考应 15 题，实际 %d" % n
    run_practice(page, 60)
    page.click("#finish-btn"); page.wait_for_timeout(400)
    assert page.evaluate("location.hash") == "#/exam"
    assert page.locator("[data-exam-card='week'] .badge.done, [data-exam-card='week'] .badge.error").count() == 1
    hist = json.loads(page.evaluate("JSON.stringify(XDY.exam.history(XDY.children.current().id))"))
    assert len(hist) == 1 and hist[0]["status"] == "done" and hist[0]["total"] == 15, "考核记录异常: %r" % hist
    # 本月月考入口仍在
    assert page.locator("[data-exam-act='start'][data-exam-type='month']").count() == 1

    # 家长中心：验证 → 设置时长 → 保存
    page.evaluate("location.hash = '#/parent'"); page.wait_for_timeout(300)
    assert page.locator("#parent-unlock").count() == 1
    page.click("#parent-unlock"); page.wait_for_timeout(250)
    gate_answer(page)
    assert page.locator("#set-daily").count() == 1
    page.fill("#set-daily", "30"); page.fill("#set-rest", "15")
    page.click("#save-settings"); page.wait_for_timeout(300)
    s = json.loads(page.evaluate("JSON.stringify(XDY.parent.get(XDY.children.current().id))"))
    assert s["dailyLimitMin"] == 30 and s["restEveryMin"] == 15, "设置未保存: %r" % s
    # 快照至少 1 份（答题过程中自动生成）
    snaps = json.loads(page.evaluate("JSON.stringify(XDY.snapshots.list(XDY.children.current().id))"))
    assert len(snaps) >= 1, "应有自动快照"

    # 报告页与关于页仍可用
    page.evaluate("location.hash = '#/report'"); page.wait_for_timeout(300)
    assert page.locator("#goto-exam").count() == 1
    page.evaluate("location.hash = '#/about'"); page.wait_for_timeout(300)
    assert page.locator("#goto-parent").count() == 1

    b.close()

assert not errors, "console/page errors: %r" % errors
print("E2E-V4 OK; errors: none")
