import uuid

from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import Client, TestCase
from django.utils import timezone

from .models import Edition, Event, Profile, Share


def uid():
    return str(uuid.uuid4())


AUTH = "/api/v1/auth/"
SHARE = "/api/v1/share/"
SYNC = "/api/v1/sync/"


class Platform(TestCase):
    def setUp(self):
        cache.clear()
        self.alice = User.objects.create(username="alice", is_superuser=True)
        self.bob = User.objects.create(username="bob")
        self.client.force_login(self.alice)
        self.id = uid()
        self.bank = dict(
            course="课程",
            chapter="单元",
            tags=[],
            questions=[
                dict(
                    stem="题干",
                    id=uid(),
                    type="fill",
                    answer=["x"],
                    analysis="",
                    options={},
                    private="hidden",
                )
            ],
        )
        self.pub = dict(op="publish", user="alice", bank=self.id, data=self.bank)
        self.ev = dict(id=uid(), kind="bank", bank=self.id, when=8, data=self.bank)

    def send(self, path, data, status=200):
        r = self.client.post(path, data, content_type="application/json")
        self.assertEqual(r.status_code, status, r.content[:300])
        return r.json()

    def test_open_signup(self):
        c = Client(enforce_csrf_checks=True)
        d = dict(
            op="register", name=" Test+1@Example.COM ", password=uid(), is_staff=True
        )
        self.assertEqual(
            c.post(AUTH, d, content_type="application/json").status_code, 403
        )
        r = c.post(
            AUTH,
            d,
            content_type="application/json",
            HTTP_X_CSRFTOKEN=c.get(AUTH).json()["csrf"],
        )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["user"], "test+1@example.com")
        self.assertFalse(r.json()["publish"] or r.json()["admin"])
        self.assertEqual(
            User.objects.get(username=r.json()["user"]).email, r.json()["user"]
        )
        self.send(AUTH, {**d, "name": "test+1@example.com"}, 400)
        self.send(AUTH, {**d, "op": "login"})

    def test_phone(self):
        d = dict(op="register", name="+86 138-0013-8123", password=uid())
        self.assertEqual(self.send(AUTH, d)["user"], "13800138123")
        self.send(AUTH, {**d, "name": "13800138123"}, 400)
        self.send(AUTH, dict(op="logout"))
        self.send(AUTH, {**d, "name": "008613800138123", "op": "login"})
        self.send(AUTH, dict(op="password", old=d["password"], password=uid()))
        self.send(AUTH, {**d, "op": "login"}, 400)

    def test_malformed(self):
        for name in [
            None,
            123,
            "12345678901",
            "11234567890",
            "1380000000",
            "guest_1",
            "a..b@x.edu",
            "a@-e.com",
            "a@b",
            "a@x.co.",
            "a@e..com",
            "@abc.net",
        ]:
            self.send(AUTH, dict(op="register", name=name, password=uid()), 400)
        self.assertEqual(User.objects.count(), 2)
        self.send(AUTH, dict(op="register", name="abc@x.net", password="12345678"), 400)

    def test_legacy_login(self):
        pw = uid()
        self.bob.set_password(pw)
        self.bob.save()
        self.client.logout()
        self.send(AUTH, dict(op="login", name="Bob", password=pw), 400)
        self.assertEqual(self.client.get(AUTH).json()["user"], "")

    def test_admin_app_icons(self):
        self.client.logout()
        login = self.client.get("/admin/login/")
        self.alice.is_staff = True
        self.alice.save()
        self.client.force_login(self.alice)
        pages = (login, self.client.get("/admin/"), self.client.get("/admin/overview/"))
        for response in pages:
            for asset in ("admin-32.png", "admin-180.png", "admin.webmanifest"):
                self.assertContains(response, f'href="/{asset}"', count=1)

    def test_dashboard(self):
        url = "/admin/overview/"
        self.client.logout()
        self.assertRedirects(
            self.client.get(url),
            "/admin/login/?next=" + url,
            fetch_redirect_response=False,
        )
        self.client.force_login(self.bob)
        self.assertEqual(self.client.get(url).status_code, 302)
        self.bob.is_staff = True
        self.bob.save()
        self.assertEqual(self.client.get(url).status_code, 403)
        self.bob.is_staff = False
        self.bob.save()
        for val in [True, False, True]:
            Event.objects.create(
                user=self.bob, uid=uid(), payload=dict(kind="answer", value=val)
            )
        Event.objects.create(user=self.bob, uid=uid(), payload=dict(kind="exam"))
        self.alice.is_staff = True
        self.alice.save()
        self.client.force_login(self.alice)
        self.assertContains(self.client.get("/admin/"), url)
        r = self.client.get(url, dict(q="BO", scope="recent"))
        self.assertContains(r, "67%")
        self.assertEqual(
            r.context["totals"], dict(accounts=1, new=1, active=1, answers=3)
        )
        self.assertEqual(r.context["page"][0].stats["exams"], 1)
        self.assertIn("no-store", r["Cache-Control"])
        self.assertNotContains(self.client.get(url, dict(scope="disabled")), "bob")
        self.assertNotContains(self.client.get(url, dict(q="unknown")), "bob")

    def test_sync(self):
        ev = dict(
            id=uid(),
            kind="answer",
            when=9,
            bank=self.id,
            qid=self.bank["questions"][0]["id"],
            value=True,
        )
        payload = dict(user="alice", events=[self.ev, ev])
        a = self.send(SYNC, payload)
        self.assertEqual(len(a["events"]), 2)
        b = self.send(SYNC, {**payload, "cursor": a["cursor"]})
        self.assertEqual(b["events"], [])
        self.assertEqual(Event.objects.count(), 2)
        self.client.force_login(self.bob)
        self.send(SYNC, payload, 400)
        self.assertEqual(self.send(SYNC, dict(user="bob"))["events"], [])

    def test_recycle_sync(self):
        events = [self.ev] + [
            dict(kind="trash", value=v, when=10, id=uid(), bank=self.id)
            for v in (True, False)
        ]
        self.send(SYNC, dict(user="alice", events=events))
        restored = self.send(SYNC, dict(user="alice"))["events"]
        self.assertEqual(restored[1:], events[1:])
        self.send(
            SYNC,
            dict(user="alice", events=[{**events[1], "id": uid(), "value": "invalid"}]),
            400,
        )

    def test_share_byline(self):
        item = self.send(SHARE, self.pub)
        self.send(
            SHARE,
            dict(
                user="alice",
                op="access",
                mode="public",
                version=1,
                shareId=item["shareId"],
            ),
        )
        Share.objects.update(title="课程 · 单元")
        day = timezone.now() - timezone.timedelta(days=3)
        Edition.objects.update(created=day)
        self.assertEqual(self.client.get(SHARE).json()[0]["uploader"], "捞我同学")
        Profile.objects.create(user=self.alice, nickname="作者")
        row = Client().get(SHARE, {"search": "单元"}).json()[0]
        self.assertEqual(row["course"], "课程")
        self.assertEqual(row["date"], timezone.localdate(day).isoformat())
        self.assertEqual(row["uploader"], "作者")
        self.assertNotIn("alice", str(row))

    def test_sync_atomic(self):
        self.send(SYNC, dict(user="alice", events=[self.ev, {"kind": "delete"}]), 400)
        self.assertFalse(Event.objects.exists())

    def test_share(self):
        share = self.send(SHARE, self.pub)
        fetch = dict(op="fetch", code=share["code"])
        self.assertEqual(self.client.get(SHARE).json(), [])
        self.send(SHARE, {**self.pub, "version": 1})
        self.send(SHARE, {**self.pub, "version": 1}, 400)
        self.assertEqual(Edition.objects.count(), 2)
        self.client.logout()
        obj = self.send(SHARE, fetch)
        self.assertEqual(obj["version"], 2)
        self.assertNotIn("private", str(obj))
        self.client.force_login(self.bob)
        self.send(
            SHARE,
            {**self.pub, "user": "bob", "shareId": share["shareId"], "version": 2},
            400,
        )
        revoke = dict(op="revoke", user="bob", code=share["code"])
        self.send(SHARE, revoke, 400)
        self.client.force_login(self.alice)
        self.send(SHARE, {**revoke, "user": "alice"})
        self.send(SHARE, fetch, 404)

    def test_expiry(self):
        share = self.send(SHARE, self.pub)
        Share.objects.update(expires=timezone.now())
        self.send(SHARE, dict(op="fetch", code=share["code"]), 404)

    def test_share_moderation_and_access(self):
        self.client.logout()
        r = self.client.post(SHARE, self.pub, content_type="application/json")
        self.assertEqual(r.status_code, 403)
        self.client.force_login(self.bob)
        pub = {**self.pub, "user": "bob", "listed": True, "status": "public"}
        share = self.send(SHARE, pub)
        self.assertEqual(share["status"], "code")
        self.assertEqual(len(share["code"]), 12)
        request = dict(
            user="bob", op="access", shareId=share["shareId"], version=1, mode="public"
        )
        pending = self.send(SHARE, request)
        self.assertEqual(pending["status"], "pending")
        self.assertEqual(self.client.get(SHARE).json(), [])
        self.alice.is_staff = True
        self.alice.save()
        moderator = Client()
        moderator.force_login(self.alice)
        path = f"/admin/study/share/{Share.objects.get().pk}/change/"
        self.assertEqual(self.client.get(path).status_code, 302)
        self.assertContains(moderator.get(path), self.bank["questions"][0]["stem"])

        def decide(item, action):
            r = moderator.post(path, dict(reviewed=item["updated"], decision=action))
            self.assertEqual(r.status_code, 302)

        decide(pending, "approve")
        public = self.client.get(SHARE).json()[0]
        self.assertEqual(len(public["code"]), 6)
        self.assertNotIn(share["code"], str(public))
        fetch = dict(op="fetch", code=public["code"].lower())
        by_short = self.send(SHARE, fetch)
        self.assertNotIn(share["code"], str(by_short))
        by_long = self.send(SHARE, dict(op="fetch", code=share["code"]))
        self.assertEqual(by_short["data"], by_long["data"])
        self.assertEqual(by_short["shareId"], share["shareId"])
        updated = self.send(SHARE, {**pub, "version": 1})
        self.assertEqual(updated["status"], "pending")
        self.send(SHARE, fetch, 404)
        self.assertEqual(self.client.get(SHARE).json(), [])
        decide(pending, "approve")
        self.send(SHARE, fetch, 404)
        decide(updated, "approve")
        self.assertEqual(self.send(SHARE, fetch)["version"], 2)
        self.send(SHARE, {**request, "mode": "code", "version": 2})
        self.send(SHARE, fetch, 404)
        reapplied = self.send(SHARE, {**request, "version": 2})
        decide(reapplied, "reject")
        self.assertEqual(
            self.send(SHARE, dict(user="bob", op="mine"))[0]["status"], "rejected"
        )
        self.assertEqual(self.client.get(SHARE).json(), [])

    def test_owner_removes_single_share_without_affecting_course(self):
        single = self.send(SHARE, self.pub)
        bundle = self.send(
            SHARE,
            dict(
                user="alice",
                op="publish",
                banks=[
                    dict(bank=self.id, data=self.bank),
                    dict(bank=uid(), data={**self.bank, "chapter": "下一章"}),
                ],
            ),
        )

        def publish(item):
            return self.send(
                SHARE,
                dict(
                    op="access",
                    user="alice",
                    mode="public",
                    version=1,
                    shareId=item["shareId"],
                ),
            )

        single, bundle = publish(single), publish(bundle)
        public = self.client.get(SHARE).json()
        self.assertEqual(len(public), 2)
        for row in public:
            self.assertTrue(row["mine"])
            self.assertNotIn("members", row)
            self.assertNotIn("owner", row)
        self.assertNotIn(single["code"], str(public))
        self.assertFalse(Client().get(SHARE).json()[0]["mine"])
        revoke = dict(
            op="revoke",
            user="alice",
            version=1,
            updated=single["updated"],
            shareId=single["shareId"],
        )
        self.client.force_login(self.bob)
        self.assertFalse(self.client.get(SHARE).json()[0]["mine"])
        self.send(SHARE, {**revoke, "user": "bob"}, 400)
        self.client.force_login(self.alice)
        self.send(SHARE, revoke)
        for code in (single["shortCode"], single["code"]):
            self.send(SHARE, dict(op="fetch", code=code), 404)
        remaining = self.client.get(SHARE).json()
        self.assertEqual([r["shareId"] for r in remaining], [bundle["shareId"]])
        self.assertEqual(self.send(SHARE, dict(op="mine", user="alice")), [bundle])
        saved = self.send(SHARE, dict(op="fetch", code=bundle["shortCode"]))
        self.assertEqual(len(saved["data"]["banks"]), 2)

    def test_group_identifiers_rotation_and_privacy(self):
        members = [
            dict(bank=self.id, data=self.bank),
            dict(
                bank=uid(), data={**self.bank, "course": "第二门", "progress": {"x": 1}}
            ),
        ]
        pub = dict(op="publish", user="alice", banks=members)
        self.send(SHARE, {**pub, "banks": members * 2}, 400)
        self.send(SHARE, {**pub, "banks": [members[0], {}]}, 400)
        self.assertFalse(Share.objects.exists())
        share = self.send(SHARE, pub)

        def get(code, status=200):
            return self.send(SHARE, dict(op="fetch", code=code), status)

        first = get(share["code"])["data"]["banks"]
        self.assertEqual(len(first), 2)
        self.assertNotIn("progress", str(first))
        self.assertNotIn("hidden", str(first))
        update = dict(version=1, user="alice", shareId=share["shareId"])
        access = dict(**update, op="access", mode="public")
        listed = self.send(SHARE, access)
        self.assertEqual(listed["status"], "public")
        self.assertEqual(get(listed["shortCode"])["data"]["banks"], first)
        self.send(
            SHARE, {**access, "mode": "private", "updated": share["updated"]}, 400
        )
        rotated = self.send(SHARE, dict(**update, op="rotate"))
        get(share["code"], 404)
        get(listed["shortCode"], 404)
        self.assertEqual(get(rotated["code"])["shareId"], share["shareId"])
        self.assertEqual(get(rotated["shortCode"])["data"]["banks"], first)
        v2 = self.send(SHARE, {**pub, **update, "banks": members[::-1]})
        self.assertEqual(v2["version"], 2)
        self.assertEqual(get(v2["shortCode"])["data"]["banks"], first[::-1])
        private = self.send(SHARE, {**access, "mode": "private", "version": 2})
        self.assertIsNone(private["code"])
        get(v2["shortCode"], 404)
        get(v2["code"], 404)
        get(Share.objects.get().code, 404)
        self.assertEqual(self.client.get(SHARE).json(), [])
        self.assertEqual(Edition.objects.count(), 2)
        enabled = self.send(SHARE, {**access, "mode": "code", "version": 2})
        self.assertEqual(get(enabled["code"])["version"], 2)
        ev = {
            **self.ev,
            "source": v2["shortCode"],
            "shareId": share["shareId"],
            "memberId": first[0]["memberId"],
            "version": 1,
        }
        saved = self.send(SYNC, dict(user="alice", events=[ev]))["events"][0]
        for k in ("shareId", "memberId", "source"):
            self.assertEqual(saved[k], ev[k])

    def test_edit_profile(self):
        import base64

        body = dict(op="profile", user="alice", nickname="同一个名字", avatar="focus")
        self.assertEqual(self.send(AUTH, body)["nickname"], "同一个名字")
        self.client.force_login(self.bob)
        self.send(AUTH, body, 400)
        body.update(user="bob")
        self.assertEqual(self.send(AUTH, body)["nickname"], "同一个名字")
        for invalid in ("", "  ", "a" * 25, chr(0)):
            self.send(AUTH, {**body, "nickname": invalid}, 400)
        for invalid in ("data:image/svg+xml,", "garbage", "@" * 87384):
            self.send(AUTH, {**body, "avatar": invalid}, 400)
        raw = base64.b64encode(bytes(65536)).decode()
        self.send(AUTH, {**body, "avatar": raw})
        self.assertEqual(self.client.get(AUTH).json()["avatar"], raw)
        self.client.logout()
        self.assertEqual(
            self.client.post(AUTH, body, content_type="application/json").status_code,
            403,
        )
        self.assertNotIn(raw, str(self.client.get(AUTH).json()))

    def test_catalog_metadata(self):
        rows = [
            dict(
                bank=self.id,
                data={
                    **self.bank,
                    "course": "中国近现代史纲要",
                    "chapter": "第五章",
                    "tags": ["期末复习"],
                },
            ),
            dict(bank=uid(), data={**self.bank, "course": "Second Subject"}),
        ]
        item = self.send(SHARE, dict(user="alice", op="publish", banks=rows))

        def search(q):
            return self.client.get(SHARE, {"search": q}).json()

        self.assertEqual(search("近代史"), [])
        data = dict(
            user="alice", op="access", mode="public", version=1, shareId=item["shareId"]
        )
        item = self.send(SHARE, data)
        for q in (
            "近代史",
            "现代史",
            "中国史纲",
            "近代史纲",
            "近现代史",
            "中国 近代史",
            "近代史 第五章",
            "期末",
            "ＳＥＣＯＮＤ",
            "subject",
            item["shortCode"].lower(),
        ):
            self.assertEqual(search(q)[0]["shareId"], item["shareId"])
        self.assertFalse(search(item["code"]))
        self.assertFalse(search("题干"))
        self.send(SHARE, {**data, "mode": "private"})
        self.assertFalse(search("期末"))

    def test_manage_in_overview(self):
        path = "/admin/overview/"
        self.alice.is_staff = True
        self.alice.save()
        for action, field, status in [
            ("grant", "publish", True),
            ("remove", "publish", False),
            ("disable", "active", False),
            ("enable", "active", True),
        ]:
            r = self.client.post(path, dict(target=self.bob.pk, action=action))
            self.assertRedirects(r, path)
            bob = User.objects.get(pk=self.bob.pk)
            self.assertEqual(
                bob.has_perm("study.publish_bank")
                if field == "publish"
                else bob.is_active,
                status,
            )
        self.assertEqual(
            self.client.post(
                path, dict(target=self.alice.pk, action="disable")
            ).status_code,
            404,
        )
        self.client.force_login(self.bob)
        obj = self.send(SHARE, {**self.pub, "user": "bob"})
        pending = self.send(
            SHARE,
            dict(
                op="access",
                mode="public",
                version=1,
                user="bob",
                shareId=obj["shareId"],
            ),
        )
        post = dict(
            target=obj["shareId"], action="approve", reviewed=pending["updated"]
        )
        path += "?tab=banks"
        self.assertEqual(self.client.post(path, post).status_code, 302)
        self.client.force_login(self.alice)
        self.assertContains(self.client.get(path + "&open=" + obj["shareId"]), "题干")
        self.client.post(path, {**post, "reviewed": "stale"})
        self.assertFalse(Share.objects.get().listed)
        self.client.post(path, post)
        current = Share.objects.get()
        self.assertTrue(current.listed)
        self.client.post(
            path, {**post, "reviewed": current.updated.isoformat(), "action": "reject"}
        )
        self.assertFalse(Share.objects.get().listed)
