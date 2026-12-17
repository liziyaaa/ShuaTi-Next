import uuid

from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import Client, TestCase
from django.utils import timezone

from .models import Edition, Event, Share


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
        self.send(AUTH, dict(op="login", name="Bob", password=pw))
        self.assertEqual(self.client.get(AUTH).json()["user"], "bob")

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
        self.send(SHARE, {**self.pub, "user": "bob"}, 403)
        revoke = dict(op="revoke", user="bob", code=share["code"])
        self.send(SHARE, revoke, 400)
        self.client.force_login(self.alice)
        self.send(SHARE, {**revoke, "user": "alice"})
        self.send(SHARE, fetch, 404)

    def test_expiry(self):
        share = self.send(SHARE, self.pub)
        Share.objects.update(expires=timezone.now())
        self.send(SHARE, dict(op="fetch", code=share["code"]), 404)
