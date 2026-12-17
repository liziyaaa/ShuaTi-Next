from django.test import TestCase, Client
from django.core.cache import cache
from django.contrib.auth.models import User
from django.utils import timezone
import uuid
from .models import Event, Invite, Share, Edition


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

    def test_csrf_and_invite(self):
        c = Client(enforce_csrf_checks=True)
        code = Invite.objects.create(publisher=True).code
        d = dict(op="register", name="test_1", password=uid(), invite=code)
        self.assertEqual(
            c.post(AUTH, d, content_type="application/json").status_code, 403
        )
        token = c.get(AUTH).json()["csrf"]
        r = c.post(AUTH, d, content_type="application/json", HTTP_X_CSRFTOKEN=token)
        self.assertTrue(r.json()["publish"])
        self.send(AUTH, {**d, "name": "test_2"}, 400)
        self.assertFalse(User.objects.filter(username="test_2").exists())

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
