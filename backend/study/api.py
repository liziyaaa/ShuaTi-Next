from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.auth.models import User, Permission
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as PasswordError
from django.db import transaction, IntegrityError, connection
from django.db.models import Q
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.utils import timezone
from rest_framework.authentication import SessionAuthentication
from django.views.decorators.cache import never_cache
from rest_framework import serializers as s
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, UserRateThrottle
import json
from .models import Event, Share, Invite, Edition


def require(test, msg="请求格式有误"):
    if not test:
        raise s.ValidationError({"error": msg})


def parsed(schema, data):
    schema = schema(data=data)
    schema.is_valid(raise_exception=True)
    return json.loads(json.dumps(schema.validated_data, default=str))


class Question(s.Serializer):
    id = s.UUIDField()
    stem = s.CharField(max_length=8000)
    type = s.ChoiceField(choices=["single", "multiple", "judge", "fill", "self"])
    options = s.DictField(child=s.CharField(max_length=2000))
    answer = s.ListField(
        child=s.CharField(max_length=4000), min_length=1, max_length=30
    )
    analysis = s.CharField(max_length=8000, allow_blank=True)

    def validate(self, data):
        opts = data["options"]
        require(set(opts) <= set("ABCDEFG"))
        if data["type"] in ("single", "multiple", "judge"):
            require(
                len(opts) >= 2 and set(data["answer"]) <= set(opts), "选项或答案无效"
            )
        return data


class Bank(s.Serializer):
    course = s.CharField(max_length=120)
    chapter = s.CharField(allow_blank=True, max_length=120)
    tags = s.ListField(child=s.CharField(max_length=60), max_length=30)
    questions = Question(many=True, allow_empty=False, max_length=5000)

    def validate_questions(self, qs):
        require(len({q["id"] for q in qs}) == len(qs), "题号重复")
        return qs


class Change(s.Serializer):
    id = s.UUIDField()
    bank = s.UUIDField()
    kind = s.ChoiceField(
        choices=["bank", "delete", "answer", "star", "master", "archive", "exam"]
    )
    when = s.IntegerField(min_value=0, max_value=9999999999999)

    def validate(self, a):
        d = self.initial_data
        k = a["kind"]
        if k == "bank":
            a["data"] = parsed(Bank, d.get("data"))
            a["base"] = (
                s.UUIDField().run_validation(d["base"]) if d.get("base") else None
            )
            if d.get("source"):
                a["source"] = s.RegexField(r"^[A-Z0-9]{12}$").run_validation(
                    d["source"]
                )
                a["version"] = s.IntegerField(min_value=1).run_validation(
                    d.get("version")
                )
        if k in ("star", "master", "answer"):
            a["qid"] = s.UUIDField().run_validation(d.get("qid"))
        if k in ("star", "master", "answer", "archive"):
            require(isinstance(d.get("value"), bool))
            a["value"] = d["value"]
        if k == "exam":
            a["data"] = parsed(Bank, d.get("data"))
            a["picks"] = s.ListField(
                child=s.ListField(
                    child=s.CharField(max_length=4000, allow_blank=True), max_length=30
                ),
                max_length=5000,
            ).run_validation(d.get("picks"))
            require(len(a["picks"]) == len(a["data"]["questions"]))
        return a


class SignThrottle(AnonRateThrottle):
    rate = "15/min"

    def get_cache_key(self, request, view):
        return "signin:" + request.META.get(
            "HTTP_X_REAL_IP", request.META.get("REMOTE_ADDR", "local")
        )


class CodeThrottle(UserRateThrottle):
    def get_ident(self, request):
        return request.META.get(
            "HTTP_X_REAL_IP", request.META.get("REMOTE_ADDR", "local")
        )

    rate = "45/min"


def health(request):
    with connection.cursor() as c:
        c.execute("SELECT 1")
    return JsonResponse({"ok": True})


def identity(request):
    u = request.user
    return Response(
        dict(
            csrf=get_token(request),
            user=u.username if u.is_authenticated else "",
            publish=u.has_perm("study.publish_bank"),
        )
    )


def checkpw(user, pw):
    try:
        validate_password(pw, user)
    except PasswordError as e:
        require(False, e.messages[0])


@never_cache
@api_view(["GET", "POST"])
@permission_classes([AllowAny])
@throttle_classes([SignThrottle])
def auth(request):
    SessionAuthentication().enforce_csrf(request)
    if request.method == "GET":
        return identity(request)
    d = request.data
    require(isinstance(d, dict))
    op = d.get("op")
    if op == "logout":
        logout(request)
        return identity(request)
    pw = s.CharField(max_length=128, trim_whitespace=False).run_validation(
        d.get("password")
    )
    if op == "password":
        require(
            request.user.is_authenticated
            and request.user.check_password(str(d.get("old", ""))),
            "旧密码不正确",
        )
        checkpw(request.user, pw)
        request.user.set_password(pw)
        request.user.save()
        update_session_auth_hash(request, request.user)
        return identity(request)
    name = s.RegexField(r"^[a-z0-9_]{3,30}$").run_validation(
        str(d.get("name", "")).lower()
    )
    if op == "register":
        u = User(username=name)
        checkpw(u, pw)
        try:
            with transaction.atomic():
                inv = (
                    Invite.objects.select_for_update()
                    .filter(code=str(d.get("invite", "")), remaining__gt=0)
                    .first()
                )
                require(
                    inv and (not inv.expires or inv.expires > timezone.now()),
                    "邀请码无效或已过期",
                )
                u.set_password(pw)
                u.save()
                if inv.publisher:
                    u.user_permissions.add(
                        Permission.objects.get(
                            content_type__app_label="study", codename="publish_bank"
                        )
                    )
                inv.remaining -= 1
                inv.save()
        except IntegrityError:
            require(False, "用户名已被使用")
    else:
        require(op == "login")
        u = authenticate(request, username=name, password=pw)
        require(u, "用户名或密码错误")
    login(request, u)
    return identity(request)


def check_owner(r):
    require(
        isinstance(r.data, dict) and r.data.get("user") == r.user.username,
        "账号已切换，请刷新后重试",
    )


@never_cache
@api_view(["POST"])
@transaction.atomic
def sync(request):
    check_owner(request)
    # Serialize per-user commits so that a cursor never skips an uncommitted id.
    u = User.objects.select_for_update().get(pk=request.user.pk)
    cursor = s.IntegerField(min_value=0, max_value=2**63 - 1).run_validation(
        request.data.get("cursor", 0)
    )
    changes = request.data.get("events", [])
    require(isinstance(changes, list) and len(changes) <= 100)
    for change in changes:
        data = parsed(Change, change)
        ev, created = Event.objects.get_or_create(
            user=u, uid=data["id"], defaults={"payload": data}
        )
        require(created or ev.payload == data, "操作编号冲突，请先备份")
    rows = []
    size = 0
    more = False
    for ev in (
        Event.objects.filter(user=u, id__gt=cursor)
        .order_by("id")
        .iterator(chunk_size=5)
    ):
        if size > 1500000 or len(rows) >= 250:
            more = True
            break
        rows.append(ev.payload)
        cursor = ev.id
        size += len(str(ev.payload))
    return Response(dict(events=rows, cursor=cursor, more=more))


def live():
    return Share.objects.filter(
        Q(expires__isnull=True) | Q(expires__gt=timezone.now()), active=True
    )


def summary(obj):
    return dict(course=obj.title, code=obj.code, version=obj.version)


@never_cache
@api_view(["GET", "POST"])
@permission_classes([AllowAny])
@throttle_classes([CodeThrottle])
def share(request):
    SessionAuthentication().enforce_csrf(request)
    if request.method == "GET":
        q = request.query_params.get("search", "")[:100]
        return Response(
            [
                summary(x)
                for x in live()
                .filter(listed=True, title__icontains=q)
                .order_by("-updated")[:40]
            ]
        )
    require(isinstance(request.data, dict))
    d = request.data
    op = d.get("op")
    if op == "fetch":
        obj = live().filter(code=str(d.get("code", "")).upper()).first()
        if not obj:
            return Response({"error": "题库码无效、已过期或已撤销"}, status=404)
        return Response(
            {**summary(obj), "data": obj.editions.get(version=obj.version).content}
        )
    if not request.user.is_authenticated:
        return Response(status=403)
    check_owner(request)
    if op == "mine":
        return Response(
            [
                dict(**summary(o), bank=str(o.bank))
                for o in live().filter(owner=request.user)
            ]
        )
    if op == "revoke":
        n = Share.objects.filter(
            owner=request.user, code=str(d.get("code", ""))
        ).update(active=False)
        require(n, "无权操作")
        return Response({"ok": True})
    if not request.user.has_perm("study.publish_bank"):
        return Response({"error": "需要发布者权限"}, status=403)
    require(op == "publish")
    bank = s.UUIDField().run_validation(d.get("bank"))
    body = parsed(Bank, d.get("data"))
    with transaction.atomic():
        User.objects.select_for_update().get(pk=request.user.pk)
        obj = live().filter(owner=request.user, bank=bank).first()
        if obj:
            require(d.get("version") == obj.version, "版本变化，请重新打开分享页面")
            obj.version += 1
            obj.listed = False
        else:
            obj = Share(owner=request.user, bank=bank)
        obj.title = body["course"]
        obj.save()
        Edition.objects.create(share=obj, version=obj.version, content=body)
    return Response(summary(obj))
