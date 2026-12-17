"""Integration suite for a disposable local DB. Start runserver on 127.0.0.1:8108 first."""

import os, shutil, tempfile, uuid, io
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from openpyxl import Workbook

base = "http://127.0.0.1:8108/"


def file():
    data = io.BytesIO()
    book = Workbook()
    sheet = book.active
    sheet.title = "任选"
    for row in [
        ["题干", "答案", "解析"],
        ["单位为{欧姆}", None, "电阻"],
        ["下列哪项能说明现象？", "AC", None, "A", None, "C"],
        ["坏题", None],
        ["判断一下", "√"],
    ]:
        sheet.append(row)
    book.save(data)
    return dict(
        name="测试.xlsx",
        mimeType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer=data.getvalue(),
    )


errors = []


def launch(browser, width=390):
    context = browser.new_context(
        viewport=dict(width=width, height=844), accept_downloads=True
    )
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on(
        "console",
        lambda msg: print("WARN", msg.text[:140]) if msg.type == "warning" else None,
    )
    page.set_default_timeout(3800)
    page.goto(base)
    expect(page.locator("h1")).to_have_text("我的题库")
    page.evaluate("navigator.serviceWorker.ready.then(()=>true)")
    return context, page


def button(p, label):
    p.get_by_role("button", name=label, exact=True).first.click()


def visual(p, name):
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    if os.getenv("SHOTS"):
        p.screenshot(
            path=os.path.join(os.environ["SHOTS"], name + ".png"), full_page=True
        )


with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=os.getenv("BROWSER_EXECUTABLE") or shutil.which("chromium"),
        args=["--no-sandbox"],
    )
    c, p = launch(browser)
    visual(p, "home")
    if os.getenv("ORIGINAL"):
        p.locator("#file").set_input_files(os.environ["ORIGINAL"])
        expect(p.locator("dialog")).to_contain_text("识别 0 题")
        button(p, "关闭")
    p.locator("#file").set_input_files(
        Path(__file__).resolve().parents[1] / "frontend/template.xlsx"
    )
    expect(p.locator("dialog")).to_contain_text("识别 6 题")
    button(p, "关闭")
    p.locator("#file").set_input_files(file())
    expect(p.locator("dialog")).to_contain_text("识别 3 题")
    button(p, "确认导入")
    button(p, "开始练习")
    button(p, "开始作答")
    expect(p.locator("main")).not_to_contain_text("欧姆")
    visual(p, "fill")
    p.locator(".fill").fill("欧姆")
    button(p, "提交答案")
    expect(p.locator("main")).to_contain_text("回答正确")
    button(p, "下一题")
    p.locator(".option").first.click()
    button(p, "收藏")
    expect(p.locator(".gold")).to_be_visible()
    c.set_offline(True)
    p.close()
    p = c.new_page()
    p.set_default_timeout(4000)
    p.goto(base)
    button(p, "继续作答")
    expect(p.locator(".picked")).to_have_count(1)
    button(p, "提交答案")
    expect(p.locator("main")).to_contain_text("回答错误")
    button(p, "下一题")
    p.locator(".option").first.click()
    button(p, "完成练习")
    button(p, "查看结果")
    expect(p.locator("main")).to_contain_text("67%")
    button(p, "错题")
    p.locator("[data-go=master]").first.click()
    button(p, "已掌握")
    button(p, "撤销")
    button(p, "题库")
    p.locator(".examlink").click()
    p.locator("dialog .line").first.click()
    button(p, "开始作答")
    expect(p.locator("main")).not_to_contain_text("欧姆")
    button(p, "答题卡") if p.get_by_role("button", name="答题卡").count() else button(
        p, "1 / 3"
    )
    button(p, "提前交卷")
    button(p, "确认交卷")
    expect(p.locator("main")).to_contain_text("0%")
    button(p, "我的")
    with p.expect_download() as dl:
        button(p, "导出完整备份")
    with tempfile.TemporaryDirectory() as d:
        path = Path(d) / "test.json"
        dl.value.save_as(path)
        c2, p2 = launch(browser, 1280)
        visual(p2, "desktop")
        p2.locator("#restore").set_input_files(path)
        button(p2, "确认替换")
        expect(p2.locator("main")).to_contain_text("测试")
    print("XLSX, offline cold restart, favorites, review, exam, backup OK", flush=True)
    if os.getenv("TEST_INVITE"):
        name = "demo_" + uuid.uuid4().hex[:10]
        password = uuid.uuid4().hex

        def sign(p, new):
            button(p, "我的")
            button(p, "登录 / 注册")
            if new:
                button(p, "使用邀请码注册")
                p.locator("input[name=invite]").fill(os.environ["TEST_INVITE"])
            p.locator("[name=name]").fill(name)
            p.locator("[name=password]").fill(password)
            button(p, "创建账号" if new else "登录")
            expect(p.locator("dialog")).to_contain_text("同步与本机题库")
            if new:
                p.locator("dialog input[type=checkbox]").first.check()
            button(p, "立即同步")
            expect(p.locator("main")).to_contain_text("已同步所选题库")

        sign(p2, True)
        c3, p3 = launch(browser)
        sign(p3, False)
        button(p3, "题库")
        expect(p3.locator("article")).to_contain_text("测试")
        button(p3, "管理题库")
        button(p3, "分享与版本管理")
        button(p3, "生成题库码")
        url = p3.locator("input[name=url]").input_value()
        c4, p4 = launch(browser)
        p4.goto(url)
        button(p4, "保存到本机")
        expect(p4.locator("article")).to_contain_text("已练 0 / 3")
        print("Two independent devices and guest share OK")
        button(p3, "发布新版本")
        expect(p3.locator("dialog")).to_contain_text("v2")
        button(p4, "管理题库")
        button(p4, "检查共享更新")
        button(p4, "更新本机副本")
        expect(p4.locator("article")).to_contain_text("v2")
        print("Explicit shared-bank update OK")
        button(p3, "关闭")
        c3.set_offline(True)
        button(p3, "开始练习")
        button(p3, "开始作答")
        p3.locator(".fill").fill("欧姆")
        button(p3, "提交答案")
        expect(p3.locator("main")).to_contain_text("回答正确")
        with p3.expect_response(lambda r: "/api/v1/sync/" in r.url and r.status == 200):
            c3.set_offline(False)
        for _ in range(2):
            button(p2, "同步与本机题库")
            button(p2, "立即同步")
            expect(p2.locator(".stats b").first).to_have_text("7")
        button(p2, "退出")
        button(p2, "退出登录")
        expect(p2.locator("main")).to_contain_text("本机访客")
        expect(p2.locator(".stats b").first).to_have_text("6")
        print("Offline sync, duplicate replay and guest isolation OK")
    assert not errors, errors
    browser.close()
