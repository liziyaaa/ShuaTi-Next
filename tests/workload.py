"""Bounded test against a disposable PostgreSQL database, never real accounts."""

import os, sys, time, uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from statistics import median

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
if not os.environ.get("PGDATABASE", "").startswith("shuati_bench_"):
    sys.exit("Set PGDATABASE to a disposable shuati_bench_* DB")
import django

django.setup()
from django.conf import settings
from django.test import Client
from django.contrib.auth.models import User
from django.db import connections
from study.models import Event

if User.objects.exists() or Event.objects.exists():
    sys.exit("Database must be empty")


def uid():
    return str(uuid.uuid4())


def client(n):
    c = Client(HTTP_HOST=settings.ALLOWED_HOSTS[0])
    c.force_login(User.objects.create(username=f"bench{n}", is_superuser=(n == 0)))
    return c


clients = [client(n) for n in range(6)]


def send(c, resource, **data):
    response = c.post(
        "/api/v1/" + resource + "/", data, content_type="application/json", secure=True
    )
    assert response.status_code == 200, response.status_code
    return response.json()


bank = uid()
questions = [
    dict(
        id=uid(),
        type="single",
        stem=f"第 {j} 题 1 + 2 = ?",
        options={"A": "3", "B": "4"},
        answer=["A"],
        analysis="算术练习",
    )
    for j in range(50)
]
body = dict(course="示例课程", chapter="第一章", tags=[], questions=questions)
code = send(clients[0], "share", user="bench0", op="publish", bank=bank, data=body)[
    "code"
]


def scenario(j):
    try:
        user = f"bench{j}"
        c = clients[j]
        times = []

        def timed(resource, **data):
            start = time.perf_counter()
            answer = send(c, resource, **data)
            times.append((time.perf_counter() - start) * 1000)
            return answer

        def ev(kind, **fields):
            return dict(id=uid(), when=1, kind=kind, bank=bank, **fields)

        assert len(timed("share", op="fetch", code=code)["data"]["questions"]) == 50
        events = (
            [ev("bank", data=body)]
            + [ev("answer", qid=q["id"], value=True) for q in questions]
            + [ev("exam", data=body, picks=[["A"] for _ in questions])]
        )
        response = timed("sync", user=user, events=events)
        assert len(response["events"]) == 52
        assert not timed("sync", user=user, cursor=response["cursor"], events=events)[
            "events"
        ]
        assert len(timed("sync", user=user, cursor=0)["events"]) == 52
        return times
    finally:
        connections.close_all()


with ThreadPoolExecutor(max_workers=3) as pool:
    samples = list(pool.map(scenario, range(6)))
for label, ms in zip(["fetch", "submit", "retry", "pull"], zip(*samples)):
    print(f"{label}: n={len(ms)}, median={median(ms):.0f}ms max={max(ms):.0f}ms")
assert Event.objects.count() == 312
print("PASS: 24 requests, 312 unique events")
