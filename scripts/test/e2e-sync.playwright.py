#!/usr/bin/env python3
"""小豆芽 · 课本同步练端到端冒烟（数/语/英各跑一课，覆盖选择/判断/数字/文字/连线/词块排序）
用法：python3 -m http.server 8898 --bind 127.0.0.1（在 app/ 下）；python3 scripts/test/e2e-sync.playwright.py [URL]
环境变量 CHROME_PATH 可指定 chromium。
"""
import json, os, sys
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8898/index.html"
EXE = os.environ.get("CHROME_PATH") or None
errors = []

def shot(page, name):
    try: page.screenshot(path="/tmp/xdy-shots/" + name + ".png")
    except Exception: pass

def answer_and_advance(page, tag):
    """处理当前题目直到进入 result"""
    for _ in range(30):
        st = json.loads(page.evaluate("(()=>{const s=XDY.view.practice; return JSON.stringify({state:s.state, idx:s.idx, type:s.questions[s.idx] ? s.questions[s.idx].q.type : null});})()"))
        if st["state"] == "result":
            return
        if st["state"] == "checked":
            page.click("#next-q"); page.wait_for_timeout(180); continue
        t = st["type"]
        if t in ("choice", "true_false"):
            page.locator(".choices .choice").first.click()
        elif t == "numeric":
            page.click('[data-key="1"]'); page.click("#confirm-num")
        elif t == "text":
            page.fill("#text-ans", "x"); page.click("#confirm-text")
        elif t == "matching":
            sels = page.locator("select[data-match]")
            n = sels.count()
            assert n == 4, "matching selects=%d" % n
            for i in range(n): sels.nth(i).select_option(index=1)
            if tag == "matching": shot(page, "41-sync-matching")
            page.click("#confirm-match")
        elif t == "word_order":
            while page.locator("[data-chunk]:not([disabled])").count() > 0:
                page.locator("[data-chunk]:not([disabled])").first.click()
            if tag == "word_order": shot(page, "42-sync-word-order")
            page.click("#confirm-order")
        else:
            raise AssertionError("unknown type " + str(t))
        page.wait_for_timeout(150)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=EXE) if EXE else p.chromium.launch()
    ctx = b.new_context(viewport={"width": 390, "height": 844})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    page.on("console", lambda m: errors.append("console.error: " + m.text) if m.type == "error" else None)

    page.goto(URL, wait_until="load"); page.wait_for_timeout(400)
    page.fill("#child-name", "朵朵"); page.click('[data-grade="3"]'); page.click('#onboard-form button[type=submit]')
    page.wait_for_timeout(400)

    for subj in ("math", "chinese", "english"):
        vid = page.evaluate("(s)=>{const ks=Object.keys(XDY_SYNC_META.volumes).filter(k=>k.split('-')[0]===s); const pref=s+'-3-1'; return ks.indexOf(pref)>=0?pref:(ks[0]||null);}", subj)
        assert vid, "no sync volume for " + subj
        page.evaluate("(o)=>{ XDY.view.book = {subject:o.s, volumeId:o.v, open:{}, openInit:null}; }", {"s": subj, "v": vid})
        page.goto(URL + "#/textbook/" + subj, wait_until="load"); page.wait_for_timeout(500)
        lessons = page.locator("[data-lesson]")
        if lessons.count() == 0:
            page.locator(".unit-head").first.click(); page.wait_for_timeout(300)
        assert page.locator("[data-lesson]").count() > 0, "no sync lessons for " + subj
        if subj == "math": shot(page, "40-textbook-sync-list")
        lid = page.locator("[data-lesson]").first.get_attribute("data-lesson")
        page.locator("[data-lesson]").first.click(); page.wait_for_timeout(350)
        assert page.evaluate("location.hash") == "#/lesson/" + lid
        assert page.locator("#start-sync").count() == 1
        if subj == "chinese":
            # 语文课次页带课文原文（可折叠，默认展开）
            assert page.locator(".passage-card").count() == 1, "chinese lesson missing passage card"
            ptext = page.locator(".passage-text, .passage-line").first.inner_text()
            assert len(ptext) >= 8, "passage text too short: " + ptext[:20]
            assert page.locator(".passage-details").get_attribute("open") is not None, "passage should be open by default"
            page.locator(".passage-sum").click(); page.wait_for_timeout(120)
            assert page.locator(".passage-details").get_attribute("open") is None, "passage should collapse on click"
            page.locator(".passage-sum").click(); page.wait_for_timeout(120)
            shot(page, "44-lesson-chinese-passage")
        if subj == "math": shot(page, "43-lesson")
        page.click("#start-sync"); page.wait_for_timeout(350)
        assert page.evaluate("location.hash") == "#/practice/lesson:" + lid
        # 记录这课出现的题型
        types = set(page.evaluate("XDY.view.practice.questions.map(x=>x.q.type)"))
        # 给截图用的题型标记
        tag = "matching" if "matching" in types else ("word_order" if "word_order" in types else "")
        answer_and_advance(page, tag)
        assert page.locator(".result-score").count() == 1
        if subj == "math": shot(page, "44-sync-result")
        page.click("#finish-btn"); page.wait_for_timeout(350)
        assert page.evaluate("location.hash") == "#/textbook/" + subj, page.evaluate("location.hash")

    # 错题本应包含同步练错题
    page.goto(URL + "#/wrong", wait_until="load"); page.wait_for_timeout(400)
    assert page.locator(".wrong-card").count() > 0, "sync wrong answers should be in wrong book"
    shot(page, "45-wrong-sync")
    page.locator(".wrong-card").first.click(); page.wait_for_timeout(300)
    assert page.locator(".sheet-title").inner_text() == "错题详情"
    page.click("[data-close]"); page.wait_for_timeout(200)

    # 关于页有聪聪学堂署名
    page.goto(URL + "#/about", wait_until="load"); page.wait_for_timeout(400)
    txt = page.locator("#content").inner_text()
    assert "聪聪学堂" in txt, "about page missing attribution"
    assert "同步练" in txt
    shot(page, "46-about-sync")

    # 课文预习卡（观潮试点：重点字/多音字/词语解释/段意/中心思想），课次页与知识点页均渲染
    page.goto(URL + "#/lesson/chinese-g4up-u1-kp1", wait_until="load"); page.wait_for_timeout(800)
    assert page.locator(".passage-card").count() == 1, "guanyao lesson missing passage card"
    assert page.locator(".handout-card").count() == 1, "guanyao lesson missing handout card"
    ht = page.locator(".handout-card").inner_text()
    for k in ("预习卡", "预习任务", "重点字", "会写 15 个", "会认 12 个", "氵部 · 15画", "多音字", "本课", "词语解释", "段意总结", "中心思想", "浩浩荡荡", "风号浪吼"):
        assert k in ht, "handout missing: " + k
    assert page.locator(".handout-card details").get_attribute("open") is not None, "handout should be open by default"
    page.locator(".handout-card .passage-sum").click(); page.wait_for_timeout(120)
    assert page.locator(".handout-card details").get_attribute("open") is None, "handout should collapse on click"
    page.locator(".handout-card .passage-sum").click(); page.wait_for_timeout(120)
    page.evaluate("document.querySelector('.handout-card').scrollIntoView()"); page.wait_for_timeout(150)
    shot(page, "47-lesson-handout")
    page.goto(URL + "#/topic/cnc_p240", wait_until="load"); page.wait_for_timeout(600)
    assert page.locator(".handout-card").count() == 1, "guanyao topic missing handout card"
    assert "段意总结" in page.locator(".handout-card").inner_text()
    shot(page, "48-topic-handout")
    # 非观潮课文不出现预习卡
    page.goto(URL + "#/lesson/chinese-g4up-u1-kp3", wait_until="load"); page.wait_for_timeout(600)
    assert page.locator(".handout-card").count() == 0, "other lessons should not show handout card"

    print("E2E-SYNC OK; errors:", errors if errors else "none")
    assert not errors
    b.close()
