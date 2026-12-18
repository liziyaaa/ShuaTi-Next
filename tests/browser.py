"""Integration suite for a disposable local DB. Start runserver on 127.0.0.1:8108 first."""

import io
import os
import re
import shutil
import uuid
from pathlib import Path

from openpyxl import Workbook
from playwright.sync_api import expect, sync_playwright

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


def launch(browser, width=390, touch=False):
    context = browser.new_context(
        viewport=dict(width=width, height=844),
        accept_downloads=True,
        has_touch=touch,
        is_mobile=touch,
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


def check_dock(p, bar, content, last):
    # Overshoot both ends and check the last card clears the bar.
    expect(p.locator(last)).to_be_visible()
    expect(p.locator(bar)).to_be_visible()
    assert p.evaluate(
        """async ([bar, content, last]) => {
        const el = document.querySelector(bar), area = document.querySelector(content);
        const rect = () => el.getBoundingClientRect();
        await Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{})));
        const y = rect().top;
        const fail = reason => { throw Error([reason, y, rect().top, rect().bottom,
            innerHeight, area.clientHeight, area.scrollHeight, area.scrollTop,
            document.querySelector(last).getBoundingClientRect().bottom].join(" ")); };
        if (!rect().height || area.scrollHeight <= area.clientHeight) return fail("no scroll");
        if (bar !== ".confirm" && Math.abs(innerHeight - rect().bottom -
            parseFloat(getComputedStyle(el).bottom)) > 1) return fail("wrong inset");
        for (const pos of [area.scrollHeight / 3, 1e6, -100]) {
            area.scrollTop = pos;
            await new Promise(requestAnimationFrame);
            if (Math.abs(rect().top - y) > 1 || window.scrollY !== 0) return fail("moved");
            if (pos === 1e6 && document.querySelector(last).getBoundingClientRect().bottom
                > y + 1) return fail("covered");
        }
        return area.scrollTop === 0;
    }""",
        [bar, content, last],
    ), (bar, p.viewport_size)


def check_sheet(p):
    title = p.locator("#dialogtitle")
    expect(title).to_be_focused()
    expect(title).to_have_css("outline-style", "none")
    close = p.locator("dialog [data-go=close]").first
    expect(close).to_have_css("outline-style", "none")
    p.keyboard.press("Tab")
    expect(close).to_be_focused()
    expect(close).to_have_css("outline-style", "solid")
    p.keyboard.press("Escape")
    expect(p.locator("dialog")).not_to_be_visible()


def visual(p, name):
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    if os.getenv("SHOTS"):
        p.evaluate("""async () => {
            await Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{})));
            await Promise.all(Array.from(document.images, img=>img.decode()))
        }""")
        p.screenshot(
            path=os.path.join(os.environ["SHOTS"], name + ".png"), full_page=True
        )


with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=os.getenv("BROWSER_EXECUTABLE") or shutil.which("chromium"),
        args=["--no-sandbox"],
    )
    c, p = launch(browser)
    expect(p).to_have_title("捞我 LAOWO")
    expect(p.locator(".resume")).to_have_count(0)
    visual(p, "home")
    button(p, "登录")
    p.locator("[name=name]").fill("learner@example.edu")
    button(p, "注册新账号")
    expect(p.locator("[name=name]")).to_have_value("learner@example.edu")
    button(p, "显示密码")
    expect(p.locator("[name=password]")).to_have_attribute("type", "text")
    button(p, "隐藏密码")
    button(p, "先用访客模式")
    button(p, "发现")
    p.locator("#catalog").fill(uuid.uuid4().hex)
    expect(p.locator("#shared")).to_contain_text("没找到这门课")
    button(p, "清除搜索")
    expect(p.locator("#catalog")).to_have_value("")
    button(p, "题库")
    if os.getenv("ORIGINAL"):
        p.locator("#file").set_input_files(os.environ["ORIGINAL"])
        expect(p.locator("dialog")).to_contain_text("识别 0 题")
        button(p, "关闭")
    p.locator("#file").set_input_files(
        Path(__file__).resolve().parents[1] / "frontend/template.xlsx"
    )
    expect(p.locator("dialog")).to_contain_text("识别 0 题")
    button(p, "关闭")
    p.locator("#file").set_input_files(file())
    expect(p.locator("dialog")).to_contain_text("识别 3 题")
    button(p, "确认导入")
    p.locator("article [data-go=choose]").first.click()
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
    expect(p.locator(".resume")).to_contain_text("2 / 3 题")
    assert p.evaluate("""async () => {
        await Promise.all(Array.from(document.images, img => img.decode()));
        return (await Promise.all(["empty","focus","review","finish","hello","search"]
              .map(name => caches.match("/duck-"+name+".webp")))).every(Boolean)
    }""")
    visual(p, "resume")
    button(p, "继续作答")
    expect(p.locator(".picked")).to_have_count(1)
    button(p, "提交答案")
    expect(p.locator("main")).to_contain_text("回答错误")
    visual(p, "incorrect")
    p.set_viewport_size(dict(width=320, height=380))
    check_dock(p, ".controls", "#page-scroll", ".feedback")
    p.locator("#page-scroll").evaluate("e => e.scrollTop = e.scrollHeight")
    button(p, "下一题")
    expect(p.locator(".reader-top")).to_contain_text("3 / 3")
    assert p.locator("#page-scroll").evaluate("e => e.scrollTop === 0")
    p.set_viewport_size(dict(width=390, height=844))
    p.locator(".option").first.click()
    button(p, "完成练习")
    button(p, "查看结果")
    expect(p.locator("main")).to_contain_text("67%")
    expect(p.locator(".score img")).to_have_attribute("src", "/duck-finish.webp")
    visual(p, "result")
    button(p, "错题")
    p.locator("[data-go=master]").first.click()
    button(p, "已掌握")
    button(p, "撤销")
    button(p, "题库")
    button(p, "刷题")
    p.locator(".examlink").click()
    p.locator("dialog .line").first.click()
    button(p, "开始作答")
    expect(p.locator("main")).not_to_contain_text("欧姆")
    p.set_viewport_size(dict(width=568, height=260))
    check_dock(p, ".controls", "#page-scroll", ".exam-note")
    p.set_viewport_size(dict(width=390, height=844))
    button(p, "答题卡") if p.get_by_role("button", name="答题卡").count() else button(
        p, "1 / 3"
    )
    expect(p.locator(".picker-summary")).to_contain_text("已答 0 / 3 题")
    p.locator("[data-go=jump][data-id='1']").click()
    p.locator(".option").first.click()
    expect(p.locator(".feedback, .option.right")).to_have_count(0)
    button(p, "2 / 3")
    expect(p.locator(".picker-summary")).to_contain_text("已答 1 / 3 题")
    expect(p.locator(".picker [aria-current]")).to_have_text("2")
    button(p, "提前交卷")
    expect(p.locator("dialog")).to_contain_text("还有 2 题未完成")
    button(p, "确认交卷")
    expect(p.locator("main")).to_contain_text("0%")
    expect(p.locator(".score img")).to_have_attribute("src", "/duck-review.webp")
    button(p, "我的")
    expect(p.get_by_text("导出完整备份")).to_have_count(0)
    button(p, "题库")
    button(p, "管理课程")
    button(p, "删除整门课程")
    button(p, "确认删除")
    expect(p.locator("article")).to_have_count(0)
    button(p, "我的")
    button(p, "回收站")
    p.locator("dialog [name=group]").check()
    button(p, "恢复所选课程")
    expect(p.locator("article")).to_have_count(1)
    c.set_offline(False)
    p2 = p
    p2.set_viewport_size(dict(width=1280, height=840))
    visual(p2, "desktop")
    print("XLSX, offline cold restart, favorites, review, exam, recycle OK", flush=True)
    if os.getenv("TEST_PUBLISHER"):
        name = os.environ["TEST_PUBLISHER"]
        password = os.environ["TEST_PASSWORD"]

        def sign(p, new):
            button(p, "我的")
            button(p, "登录 / 注册")
            p.locator("[name=name]").fill(name)
            p.locator("[name=password]").fill(password)
            p.locator("dialog [type=submit]").click()
            if new:
                expect(p.locator("dialog")).to_contain_text("同步与本机题库")
                p.locator("dialog input[type=checkbox]").first.check()
                with p.expect_response(
                    lambda r: "/api/v1/sync/" in r.url and r.status == 200
                ):
                    button(p, "立即同步")
            expect(p.locator(".profile-edit")).to_contain_text("捞我同学")
            expect(p.locator(".stats b").first).to_have_text("6")

        sign(p2, True)
        c3, p3 = launch(browser)
        sign(p3, False)
        button(p3, "题库")
        expect(p3.locator("article")).to_contain_text("测试")
        button(p3, "管理题库")
        button(p3, "分享本章")
        button(p3, "生成题库码")
        url = p3.locator("input[name=url]").input_value()
        c4, p4 = launch(browser)
        p4.goto(url)
        button(p4, "保存到本机")
        expect(p4.locator("article")).to_contain_text("3 题")
        print("Two independent devices and guest share OK")
        with p3.expect_response(
            lambda r: "/api/v1/share/" in r.url and r.status == 200
        ) as published:
            button(p3, "发布新版本")
        assert published.value.json()["version"] == 2
        expect(p3.locator(".share-row")).to_contain_text(
            re.compile(r"\d{4}-\d{2}-\d{2}")
        )
        button(p4, "管理题库")
        button(p4, "检查共享更新")
        button(p4, "更新本机副本")
        expect(p4.locator("article")).not_to_contain_text("v2")
        print("Explicit shared-bank update OK")
        button(p3, "关闭")
        c3.set_offline(True)
        p3.locator("article [data-go=choose]").first.click()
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
        button(p3, "暂存退出")
        button(p3, "管理课程")
        button(p3, "删除整门课程")
        with p3.expect_response(
            lambda r: "/api/v1/sync/" in r.url and r.status == 200, timeout=15000
        ):
            p3.route("**/api/v1/sync/", lambda route: route.abort(), times=1)
            button(p3, "确认删除")
        button(p2, "同步与本机题库")
        button(p2, "立即同步")
        expect(p2.locator(".stats b").first).to_have_text("0")
        button(p2, "回收站")
        p2.locator("dialog [name=group]").check()
        with p2.expect_response(lambda r: "/api/v1/sync/" in r.url and r.status == 200):
            button(p2, "恢复所选课程")
        button(p2, "我的")
        expect(p2.locator(".stats b").first).to_have_text("7")
        print("Retry after failed upload, second-device recycle and recovery OK")
        button(p2, "退出")
        button(p2, "退出登录")
        expect(p2.locator("main")).to_contain_text("本机访客")
        expect(p2.locator(".stats b").first).to_have_text("6")
        print("Offline sync, duplicate replay and guest isolation OK")
    if os.getenv("BANK_FILE"):
        import json
        import secrets

        source = Path(os.environ["BANK_FILE"])
        data = json.loads(source.read_text())
        name = uuid.uuid4().hex[:9] + "@example.edu"
        pw1 = uuid.uuid4().hex
        c5, p5 = launch(browser, 390, touch=True)
        p5.set_default_timeout(15000)
        button(p5, "登录")
        button(p5, "注册新账号")
        visual(p5, "sign")

        def signup(page, account):
            page.locator("[name=name]").fill(account)
            page.locator("[name=password]").fill(pw1)
            page.locator("[name=again]").fill(pw1)
            button(page, "创建账号")

        signup(p5, "abc#example.com")
        expect(p5.locator("#sign-error")).to_contain_text("请输入有效")
        signup(p5, name.upper())
        expect(p5.locator(".profile-edit")).to_contain_text("捞我同学")
        expect(p5.locator("main")).not_to_contain_text(name)
        button(p5, "编辑资料")
        p5.locator("[name=nickname]").fill("复习中")
        p5.locator("#photo").set_input_files(
            Path(__file__).resolve().parent.parent / "frontend/192.png"
        )
        expect(p5.locator("#avatar-preview canvas")).to_be_visible()
        visual(p5, "profile-edit")
        button(p5, "保存")
        expect(p5.locator(".profile-edit")).to_contain_text("复习中")
        visual(p5, "profile-done")
        assert p5.evaluate("""() => {
            const x = s => document.querySelector(s).getBoundingClientRect().left;
            return Math.abs(x(".profile-edit .avatar") - x(".profile .stats")) < 1;
        }""")
        check_dock(p5, "nav", "#page-scroll", "[data-go=version]")
        for action in ("sync", "exams", "password", "mine", "theme", "editProfile"):
            p5.locator(f"main [data-go={action}]").tap()
            check_sheet(p5)
        print("Touch sheets, keyboard focus, profile alignment and navigation OK")
        button(p5, "题库")
        p5.locator("#file").set_input_files(source)
        expect(p5.locator("dialog")).to_contain_text(
            f"识别 {len(data['questions'])} 题"
        )
        expect(p5.locator("[data-group]:checked")).to_have_count(len(data["banks"]))
        expect(p5.locator("[name=upload]")).to_be_checked()
        visual(p5, "preview")
        check_dock(
            p5, ".confirm", ".preview-scroll", ".preview-scroll section:last-child"
        )
        with p5.expect_response(
            lambda r: "/api/v1/sync/" in r.url and r.status == 200, timeout=30000
        ):
            button(p5, "确认导入")
            expect(p5.locator("article")).to_have_count(len(data["banks"]))
            expect(p5.locator(".course")).to_have_count(
                len({b["course"] for b in data["banks"]})
            )
        expect(p5.locator("#toast")).to_be_hidden(timeout=6000)
        visual(p5, "courses")
        p5.locator("#filter").fill(uuid.uuid4().hex)
        button(p5, "清除搜索")
        expect(p5.locator("#filter")).to_have_value("")
        p5.locator("summary").first.click()
        visual(p5, "expanded")
        check_dock(p5, "nav", "#page-scroll", ".course:last-child")
        button(p5, "分享整门课")
        expect(p5.locator("dialog")).to_contain_text("生成题库码")
        expect(p5.locator("dialog")).to_contain_text(
            p5.locator("summary strong").first.inner_text()
        )
        button(p5, "关闭")
        p5.locator("article [data-go=choose]").first.click()
        button(p5, "开始作答")
        visual(p5, "practice")
        q = p5.locator(".question h2").text_content()
        record = next(t for t in data["questions"] if q in t["stem"])
        assert record["type"] == "single"
        with p5.expect_response(
            lambda r: "/api/v1/sync/" in r.url and r.status == 200, timeout=20000
        ):
            p5.locator(".option[data-id=" + record["answer"] + "]").click()
            expect(p5.locator(".feedback")).to_contain_text("回答正确")
        visual(p5, "answer")
        p5.set_viewport_size(dict(width=375, height=480))
        check_dock(p5, ".controls", "#page-scroll", ".feedback")
        p5.set_viewport_size(dict(width=390, height=844))
        button(p5, "暂存退出")
        expect(p5.locator(".resume")).to_be_visible()
        p5.set_viewport_size(dict(width=430, height=900))
        visual(p5, "continue")
        p5.set_viewport_size(dict(width=1280, height=840))
        expect(p5.locator("header nav")).to_be_visible()
        visual(p5, "continue-desktop")
        # A filtered view must still rename the entire course, including the paused run.
        p5.set_viewport_size(dict(width=375, height=830))
        title = p5.locator(".resume strong").inner_text()
        renamed = title + "（复习）"
        original = p5.locator(".course").first
        count = original.locator("article").count()
        chapter = original.locator("article strong").first.text_content()
        p5.locator("#filter").fill(chapter)
        button(p5, "管理课程")
        expect(p5.locator("dialog [name=course]")).to_have_value(title)
        expect(p5.locator("dialog")).to_contain_text(f"{count} 章")
        visual(p5, "course-edit")
        p5.locator("dialog [name=course]").fill(renamed)
        with p5.expect_response(
            lambda r: "/api/v1/sync/" in r.url and r.status == 200, timeout=30000
        ):
            button(p5, "保存名称")
            expect(p5.locator(".resume strong")).to_have_text(renamed)
            expect(original.locator("article")).to_have_count(count)
            expect(original.locator("article").first).to_contain_text("已练 1")
        c6, p6 = launch(browser, 1280)
        button(p6, "登录")
        p6.locator("[name=name]").fill(name)
        p6.locator("[name=password]").fill(pw1)
        p6.locator("dialog [type=submit]").click()
        expect(p6.locator(".stats b").first).to_have_text("1", timeout=30000)
        expect(p6.locator(".profile-edit")).to_contain_text("复习中")
        expect(p6.locator(".profile-edit canvas")).to_be_visible()
        button(p6, "题库")
        expect(p6.locator("article")).to_have_count(len(data["banks"]))
        expect(p6.locator("summary strong").first).to_have_text(renamed)
        expect(p6.locator(".course").first.locator("article")).to_have_count(count)
        visual(p6, "restored")
        # Share the original file with a separate guest. No fixtures are seeded online.
        p5.set_viewport_size(dict(width=375, height=830))
        button(p5, "题库操作")
        button(p5, "分享课程")
        boxes = p5.locator("dialog [name=course]")
        assert boxes.count() == len({b["course"] for b in data["banks"]})
        for box in boxes.all():
            box.check()
        visual(p5, "share-pick")
        button(p5, "下一步")
        visual(p5, "share-preview")
        button(p5, "生成题库码")
        private_url = p5.locator("input[name=url]").input_value()
        assert len(private_url.split("#share=")[1]) == 12
        visual(p5, "share-manage")
        button(p5, "二维码")
        expect(p5.locator(".share-qr svg")).to_be_visible()
        visual(p5, "share-qr")
        button(p5, "返回")
        button(p5, "申请公开")
        button(p5, "确认")
        expect(p5.locator(".share-row")).to_contain_text("审核中")
        cg, guest = launch(browser, 320)
        guest.set_default_timeout(20000)
        guest.goto(private_url)
        expect(guest.locator("dialog")).to_contain_text(
            str(len(data["questions"])) + " 题"
        )
        visual(guest, "share-import")
        button(guest, "保存到本机")
        expect(guest.locator("article")).to_have_count(len(data["banks"]))
        expect(guest.locator(".ring")).to_have_count(0)
        button(p5, "更换题库码")
        button(p5, "确认")
        next_url = p5.locator("input[name=url]").input_value()
        assert private_url != next_url
        guest.goto(next_url)
        button(guest, "更新本机题库码")
        expect(guest.locator("article")).to_have_count(len(data["banks"]))
        with p5.expect_response(
            lambda r: "/api/v1/share/" in r.url and r.status == 200
        ) as published:
            button(p5, "发布新版本")
        assert published.value.json()["version"] == 2
        expect(p5.locator(".share-row")).to_contain_text(
            re.compile(r"\d{4}-\d{2}-\d{2}")
        )
        guest.goto(next_url)
        button(guest, "更新本机副本")
        expect(guest.locator("article")).to_have_count(len(data["banks"]))
        expect(guest.locator("article").first).not_to_contain_text("v2")
        print(
            "Ordinary account, QR, real course bundle, guest progress isolation, rotation and update OK"
        )
        c7, p7 = launch(browser, 320)
        button(p7, "登录")
        button(p7, "注册新账号")
        signup(p7, "138123")
        expect(p7.locator("#sign-error")).to_contain_text("请输入有效")
        number = "139" + str(secrets.randbelow(10**8)).zfill(8)
        signup(p7, "+86 " + number)
        expect(p7.locator(".profile-edit")).to_contain_text("捞我同学")
        expect(p7.locator("main")).not_to_contain_text(number)
        visual(p7, "profile")
        button(p7, "退出")
        button(p7, "退出登录")
        button(p7, "登录 / 注册")
        p7.locator("[name=name]").fill(number)
        p7.locator("[name=password]").fill(pw1)
        p7.locator("dialog [type=submit]").click()
        expect(p7.locator(".profile-edit")).to_contain_text("捞我同学")
        expect(p7.locator("main")).not_to_contain_text(number)
        print(
            "Email and phone signup, validation, full import, synced bank and progress OK"
        )
        p7.goto(next_url)
        expect(p7.locator("dialog [name=upload]")).to_be_checked()
        with p7.expect_response(
            lambda r: "/api/v1/sync/" in r.url and r.status == 200, timeout=30000
        ) as saved:
            button(p7, "保存到本机")
        assert len(saved.value.request.post_data_json["events"]) == len(data["banks"])
        print("Signed-in shared copy queued and saved to cloud OK")
        if os.getenv("TEST_PUBLISHER"):
            p8 = browser.new_page(viewport=dict(width=1280, height=830))
            p8.goto(base + "admin/overview/")
            visual(p8, "admin-signin")
            p8.locator("[name=username]").fill(os.environ["TEST_PUBLISHER"])
            p8.locator("[name=password]").fill(os.environ["TEST_PASSWORD"])
            p8.locator("[type=submit]").click()
            expect(p8.locator("h1")).to_have_text("用户概览")
            p8.locator("input[name=q]").fill(name)
            button(p8, "查询")
            expect(p8.locator("tbody tr")).to_have_count(1)
            expect(p8.locator("tbody")).to_contain_text("100%")
            visual(p8, "admin-stats")
            p8.set_viewport_size(dict(width=375, height=810))
            visual(p8, "admin-mobile")
            button_link = p8.get_by_role("link", name="题库审核")
            button_link.click()
            p8.get_by_role("link", name="查看题目").first.click()
            assert "/admin/overview/" in p8.url
            expect(p8.locator(".review-card details")).to_have_count(len(data["banks"]))
            visual(p8, "moderation")
            p8.locator(".review-card details summary").first.click()
            assert p8.evaluate("""async () => {
                const bar = document.querySelector(".review-bar");
                const first = document.querySelector(".review-card li");
                first.scrollIntoView();
                const top = bar.getBoundingClientRect().top;
                scrollBy(0, 400);
                await new Promise(requestAnimationFrame);
                return Math.abs(bar.getBoundingClientRect().top - top) < 1 &&
                    Math.abs(bar.getBoundingClientRect().bottom - innerHeight) < 1;
            }""")
            button(p8, "通过并公开")
            expect(p8.locator(".notice")).to_contain_text("通过")
            button(guest, "发现")
            expect(guest.locator(".shared-item")).to_have_count(1)
            expect(guest.locator("#shared [data-go=manageShare]")).to_have_count(0)
            if any("近现代史" in bank["course"] for bank in data["banks"]):
                guest.locator("#catalog").fill("近代史")
                expect(guest.locator(".shared-item")).to_have_count(1)
            visual(guest, "share-public")
            guest.locator(".shared-item").first.click()
            expect(guest.locator("dialog")).to_contain_text("当前已是最新版本")
            button(guest, "更新本机题库码")
            expect(guest.locator("article")).to_have_count(len(data["banks"]))
            button(p5, "关闭")
            button(p5, "我的")
            button(p5, "我的分享")
            p5.locator('dialog [data-go="manageShare"]').first.click()
            expect(p5.locator(".share-row")).to_contain_text("已公开")
            assert len(p5.locator(".share-code b").inner_text()) == 6
            button(p5, "改为仅凭码")
            button(p5, "确认")
            expect(p5.locator(".share-row")).to_contain_text("仅凭码")
            button(guest, "发现")
            expect(guest.locator(".shared-item")).to_have_count(0)
            button(guest, "题库")
            expect(guest.locator("article")).to_have_count(len(data["banks"]))
            button(p5, "申请公开")
            button(p5, "确认")
            expect(p5.locator(".share-row")).to_contain_text("审核中")
            p8.goto(base + "admin/overview/")
            p8.get_by_role("link", name="题库审核").click()
            p8.get_by_role("link", name="查看题目").first.click()
            button(p8, "通过并公开")
            expect(p8.locator(".notice")).to_contain_text("通过")
            button(p5, "关闭")
            button(p5, "发现")
            expect(p5.locator("#shared [data-go=manageShare]")).to_have_count(1)
            expect(p5.locator(".byline")).to_contain_text("复习中")
            expect(p5.locator(".byline")).to_contain_text(
                re.compile(r"\d{4}-\d{2}-\d{2}")
            )
            visual(p5, "owner-list")
            button(p5, "管理")
            button(p5, "删除分享")
            expect(p5.locator("dialog")).to_contain_text(f"{len(data['banks'])} 章")
            button(p5, "确认删除")
            expect(p5.locator("dialog")).not_to_be_visible()
            expect(p5.locator(".shared-item")).to_have_count(0)
            button(p5, "题库")
            expect(p5.locator("article")).to_have_count(len(data["banks"]))
            expect(p5.locator(".resume strong")).to_have_text(renamed)
            # The recipient can still edit the downloaded copy offline.
            cg.set_offline(True)
            button(guest, "刷题")
            guest.locator("summary").filter(has_text=renamed).click()
            button(guest, "管理题库")
            button(guest, "编辑章节")
            expect(guest.locator("dialog [name=course]")).to_have_count(0)
            guest.locator("[name=chapter]").fill("章节改名")
            button(guest, "保存修改")
            expect(guest.locator("article")).to_have_count(len(data["banks"]))
            guest.locator("article").filter(has_text="章节改名").locator(
                "[data-go=menu]"
            ).click()
            button(guest, "移动章节")
            guest.locator("select[name=target]").select_option("new")
            guest.locator("input[name=course]").fill("临时分组")
            button(guest, "确认移动")
            expect(guest.locator(".course[open] article")).to_have_count(1)
            button(guest, "管理课程")
            guest.locator("input[name=course]").fill(renamed)
            button(guest, "保存名称")
            expect(guest.locator("dialog")).to_contain_text("确认合并")
            button(guest, "关闭")
            expect(guest.locator(".course[open] article")).to_have_count(1)
            button(guest, "管理课程")
            button(guest, "合并到其他课程")
            guest.locator("select[name=target]").select_option(
                label=f"{renamed}（{count - 1} 章）"
            )
            button(guest, "下一步")
            expect(guest.locator("dialog")).to_contain_text(f"全部 {count} 章")
            visual(guest, "course-merge")
            button(guest, "确认合并")
            expect(guest.locator(".course[open] article")).to_have_count(count)
            expect(guest.locator(".course[open]")).to_contain_text("章节改名")
            expect(guest.locator("article")).to_have_count(len(data["banks"]))
            button(guest, "管理课程")
            button(guest, "删除整门课程")
            expect(guest.locator("dialog")).to_contain_text(f"{count} 章")
            button(guest, "确认删除")
            expect(guest.locator("article")).to_have_count(len(data["banks"]) - count)
            button(guest, "我的")
            button(guest, "回收站")
            guest.locator("dialog [name=group]").check()
            button(guest, "恢复所选课程")
            expect(guest.locator("article")).to_have_count(len(data["banks"]))
            print("Filtered rename, cross-device progress, offline move and merge OK")
            print(
                "Moderation, catalog, short code recognition, unlisting and revocation OK"
            )
            p8.goto(base + "admin/overview/")
            button(p8, "退出管理")
            p8.goto(base + "admin/overview/")
            expect(p8.locator("h1")).to_have_text("管理登录")
            print("Staff dashboard, learner stats and logout OK")
    assert not errors, errors
    browser.close()
