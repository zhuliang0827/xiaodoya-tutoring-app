#!/usr/bin/env python3
"""小豆芽 · 浏览器端到端冒烟（可选；提交前本地跑一遍）
用法：
  python3 -m http.server 8898 --bind 127.0.0.1   # 在 app/ 目录下起服务
  python3 scripts/test/e2e.playwright.py [APP_URL]
环境变量：CHROME_PATH 指定 chromium 可执行文件（默认用 playwright 自带）
覆盖：建档 → 今天 → 教材 → 知识点 → 练习（选择/数字）→ 结果 → 错题 → 错题复习 → 报告 → 关于 → 备份导出/导入 → 家长验证 → 清除数据
"""
import os, re, sys
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8898/index.html"
EXE = os.environ.get("CHROME_PATH") or None
errors = []

def gate_answer(page, expect_ok=True):
    """读取家长验证算式并作答"""
    text = page.locator(".sheet [aria-label='验证题']").inner_text()
    m = re.match(r"\s*(\d+)\s*×\s*(\d+)\s*−\s*(\d+)\s*=", text)
    assert m, "gate text: " + text
    ans = int(m.group(1)) * int(m.group(2)) - int(m.group(3))
    page.fill("#gate-ans", str(ans if expect_ok else ans + 1))
    page.click('[data-act="gate-ok"]')
    page.wait_for_timeout(250)
    return ans

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=EXE) if EXE else p.chromium.launch()
    ctx = b.new_context(viewport={"width": 390, "height": 844})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    page.on("console", lambda m: errors.append("console.error: " + m.text) if m.type == "error" else None)

    page.goto(URL, wait_until="load"); page.wait_for_timeout(400)
    assert page.evaluate("location.hash") == "#/onboarding"
    page.fill("#child-name", "朵朵"); page.click('[data-grade="3"]'); page.click('#onboard-form button[type=submit]')
    page.wait_for_timeout(400)
    assert page.evaluate("location.hash") == "#/today"
    assert page.locator(".task-card").count() == 1

    # 教材
    page.click('[data-tab="textbook"]'); page.wait_for_timeout(300)
    assert page.locator(".unit").count() > 0
    # 今天 → 知识点 → 练习
    page.click('[data-tab="today"]'); page.wait_for_timeout(200)
    page.click("#start-topic"); page.wait_for_timeout(300)
    assert page.locator("#start-practice").count() == 1
    page.click("#start-practice"); page.wait_for_timeout(300)
    for i in range(4):
        if page.locator(".choices .choice").count():
            page.locator(".choices .choice").first.click()
        else:
            page.click('[data-key="1"]'); page.click("#confirm-num")
        page.wait_for_timeout(200)
        page.click("#next-q"); page.wait_for_timeout(200)
    assert page.locator(".result-score").count() == 1
    page.click("#finish-btn"); page.wait_for_timeout(300)

    # 错题本 → 全部重做
    page.click('[data-tab="wrong"]'); page.wait_for_timeout(300)
    n_wrong = page.locator(".wrong-card").count()
    if n_wrong:
        page.click("#review-all"); page.wait_for_timeout(300)
        assert page.evaluate("location.hash") == "#/practice/review"
        q = page.evaluate("(()=>{const s=XDY.view.practice; return s.questions[s.idx].q;})()")
        if q["type"] == "choice":
            page.click('[data-choice="%s"]' % q["answer"])
        else:
            for ch in str(q["answer"]): page.click('[data-key="%s"]' % ch)
            page.click("#confirm-num")
        page.wait_for_timeout(200)
        assert "答对了" in page.locator(".feedback").inner_text()
        page.evaluate("XDY.view.practice = null; XDY.go('wrong')"); page.wait_for_timeout(300)

    # 报告
    page.click('[data-tab="report"]'); page.wait_for_timeout(300)
    assert page.locator(".kpi-value").count() == 2

    # 关于：备份导出 / 导入
    page.click("#goto-about"); page.wait_for_timeout(300)
    assert page.locator("#export-backup").count() == 1 and page.locator("#import-backup").count() == 1
    backup = page.evaluate("JSON.stringify(XDY.backup.build())")
    page.click("#export-backup"); page.wait_for_timeout(250)
    import json as _json
    _shown = _json.loads(page.locator("#backup-text").input_value())
    _expect = _json.loads(backup)
    _shown.pop("exportedAt", None); _expect.pop("exportedAt", None)
    assert _shown == _expect
    page.click('[data-close]'); page.wait_for_timeout(200)
    # 训练一条错题，再导入备份验证覆盖恢复
    page.evaluate("XDY.recordAnswer(XDY.children.current().id, 'cnm_p074', 'cnm_p074_q1', false)")
    page.click("#import-backup"); page.wait_for_timeout(250)
    page.fill("#import-text", backup)
    page.click('[data-act="import"]'); page.wait_for_timeout(250)
    page.click('[data-act="yes"]'); page.wait_for_timeout(250)
    gate_answer(page)
    page.wait_for_timeout(400)
    assert page.evaluate("location.hash") == "#/today"
    _bk = _json.loads(backup)
    _cid = page.evaluate("XDY.children.current().id")
    _expect_wrong = sorted(_bk["states"].get(_cid, {}).get("wrong", {}).keys())
    _actual_wrong = sorted(page.evaluate("Object.keys(XDY.state.get(XDY.children.current().id).wrong)"))
    assert _expect_wrong == _actual_wrong, (expected_wrong, actual_wrong)
    # 修改档案需要家长验证
    page.goto(URL + "#/about", wait_until="load"); page.wait_for_timeout(500)
    page.locator("[data-edit]").first.click(); page.wait_for_timeout(250)
    gate_answer(page, expect_ok=False)
    assert "答案不对" in page.locator("#toast").inner_text()
    gate_answer(page)
    page.wait_for_timeout(300)
    assert page.evaluate("location.hash").startswith("#/onboarding/")
    page.goto(URL + "#/about", wait_until="load"); page.wait_for_timeout(500)
    # 清除数据：确认 → 家长验证 → 回到建档
    page.locator("#clear-data").scroll_into_view_if_needed(); page.click("#clear-data"); page.wait_for_timeout(200)
    page.click('[data-act="clear"]'); page.wait_for_timeout(250)
    gate_answer(page)
    page.wait_for_timeout(400)
    assert page.evaluate("location.hash") == "#/onboarding"
    assert page.evaluate("XDY.children.list().length") == 0

    print("E2E OK; errors:", errors if errors else "none")
    assert not errors
    b.close()
