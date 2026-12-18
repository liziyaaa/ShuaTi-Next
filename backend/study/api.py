import base64
import json
import unicodedata
import uuid
from datetime import timedelta

from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as PasswordError
from django.db import IntegrityError, connection, transaction
from django.db.models import Case, OuterRef, Q, Subquery, When
from django.db.models.fields.json import KT
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.utils import timezone
from django.views.decorators.cache import never_cache
from rest_framework import serializers as s
from rest_framework.authentication import SessionAuthentication
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, UserRateThrottle

from .accounts import account_name, can_report
from .catalog import match_metadata, search_text
from .models import Edition, Event, Profile, Share, available_code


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
        choices=[
            "bank",
            "delete",
            "answer",
            "star",
            "master",
            "archive",
            "trash",
            "exam",
        ]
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
                a["source"] = s.RegexField(
                    r"^(?:[A-Z0-9]{6}|[A-Z0-9]{12})$"
                ).run_validation(d["source"])
                if d.get("shareId") or d.get("memberId"):
                    for key in ("shareId", "memberId"):
                        a[key] = s.UUIDField().run_validation(d.get(key))
                a["version"] = s.IntegerField(min_value=1).run_validation(
                    d.get("version")
                )
        if k in ("star", "master", "answer"):
            a["qid"] = s.UUIDField().run_validation(d.get("qid"))
        if k in ("star", "master", "answer", "archive", "trash"):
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
        if request.method == "GET":
            return None
        return "signin:" + request.META.get(
            "HTTP_X_REAL_IP", request.META.get("REMOTE_ADDR", "local")
        )


class SyncThrottle(UserRateThrottle):
    rate = "90/min"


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
    profile = getattr(u, "profile", None)
    return Response(
        dict(
            csrf=get_token(request),
            user=u.username if u.is_authenticated else "",
            nickname=profile.nickname if profile else "捞我同学",
            avatar=profile.avatar if profile else "hello",
            publish=can_list(u),
            admin=can_report(u),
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
    if op == "profile":
        if not request.user.is_authenticated:
            return Response(status=403)
        check_owner(request)
        nickname = d.get("nickname")
        require(
            isinstance(nickname, str)
            and 1 <= len(nickname.strip()) <= 24
            and not any(unicodedata.category(c) in ("Cc", "Cs") for c in nickname)
            and any(c.isprintable() and not c.isspace() for c in nickname),
            "请输入 1 至 24 个字符的用户名",
        )
        avatar = d.get("avatar")
        require(isinstance(avatar, str), "请选择头像")
        if avatar not in ("hello", "focus", "finish", "search", "review", "empty"):
            # Only a fixed RGBA thumbnail, never accept original files or URLs.
            size = 128 * 128 * 4
            require(len(avatar) == 4 * ((size + 2) // 3), "头像格式不正确")
            try:
                raw = base64.b64decode(avatar, validate=True)
            except ValueError:
                require(False, "头像格式不正确")
            require(len(raw) == size, "头像格式不正确")
        Profile.objects.update_or_create(
            user=request.user, defaults={"nickname": nickname.strip(), "avatar": avatar}
        )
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
    require(op in ("login", "register"))
    name = account_name(d.get("name"))
    require(name, "请输入有效的邮箱或中国大陆手机号")
    if op == "register":
        u = User(username=name, email=name if "@" in name else "")
        checkpw(u, pw)
        u.set_password(pw)
        try:
            with transaction.atomic():
                # username is unique in the DB, including concurrent signups.
                u.save(force_insert=True)
        except IntegrityError:
            require(False, "该账号已注册，请直接登录")
    else:
        u = authenticate(request, username=name, password=pw)
        require(u, "账号或密码错误")
    login(request, u)
    return identity(request)


def check_owner(r):
    require(
        isinstance(r.data, dict) and r.data.get("user") == r.user.username,
        "账号已切换，请刷新后重试",
    )


@never_cache
@api_view(["POST"])
@throttle_classes([SyncThrottle])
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
        require(
            created or ev.payload == data, "操作编号冲突，请保留本机数据并联系管理员"
        )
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


def can_list(user):
    return user.has_perm("study.publish_bank") or (
        user.is_staff and user.has_perm("study.change_share")
    )


def with_details(qs):
    edition = Edition.objects.filter(
        share_id=OuterRef("pk"), version=OuterRef("version")
    )
    return (
        qs.annotate(
            published=Subquery(edition.values("created")[:1]),
            single_title=Subquery(
                edition.annotate(name=KT("content__course")).values("name")[:1]
            ),
        )
        .select_related("owner__profile")
        .defer("owner__profile__avatar")
    )


def summary(obj, *, owner=False, code=None):
    if not hasattr(obj, "published"):
        obj = with_details(Share.objects).get(pk=obj.pk)
    nickname = getattr(getattr(obj.owner, "profile", None), "nickname", "")
    if (
        not nickname
        or nickname == obj.owner.username
        or "@" in nickname
        or nickname.replace("+", "").replace(" ", "").isdigit()
    ):
        nickname = "捞我同学"
    result = dict(
        course=obj.single_title or obj.title,
        uploader=nickname,
        date=timezone.localdate(obj.published or obj.updated).isoformat(),
        shareId=str(obj.share_id),
        code=code or obj.short_code,
        version=obj.version,
        chapters=len(obj.members) or 1,
    )
    if owner:
        result.update(
            bank=str(obj.bank),
            members=obj.members or [str(obj.bank)],
            status=obj.status,
            updated=obj.updated.isoformat(),
            code=None if obj.private else obj.code,
            shortCode=obj.short_code if obj.listed else None,
        )
    return result


def publication(d):
    rows = d.get("banks", [d])
    require(isinstance(rows, list) and 1 <= len(rows) <= 200, "一次可分享 1 至 200 章")
    members, banks = [], []
    total = 0
    for row in rows:
        require(isinstance(row, dict))
        key = str(s.UUIDField().run_validation(row.get("bank")))
        require(key not in members, "不能重复分享同一章")
        members.append(key)
        data = parsed(Bank, row.get("data"))
        total += len(data["questions"])
        require(total <= 10000, "一次最多分享 10000 题")
        banks.append(data)
    require(
        len(json.dumps(banks, ensure_ascii=False, separators=(",", ":")).encode())
        <= 4800000,
        "分享内容超过 4.8 MB，请分开分享",
    )
    return members, banks


def check_version(obj, d):
    require(
        d.get("version") == obj.version
        and d.get("updated", obj.updated.isoformat()) == obj.updated.isoformat(),
        "分享已变化，请重新打开",
    )


def publish(user, d, owned, members, banks):
    single = len(members) == 1
    if d.get("shareId"):
        obj = owned.filter(share_id=s.UUIDField().run_validation(d["shareId"])).first()
        require(obj, "分享已失效或无权操作")
    elif single:
        obj = owned.filter(bank=members[0]).first()
    else:
        obj = next(
            (item for item in owned if sorted(item.members) == sorted(members)), None
        )
    if obj:
        check_version(obj, d)
        require(
            sorted(obj.members or [str(obj.bank)]) == sorted(members), "分享范围已变化"
        )
        obj.version += 1
        if obj.listed and not can_list(user):
            obj.set_access("pending")
        elif obj.review == "rejected":
            obj.set_access("code")
    else:
        require(d.get("version") is None, "原分享已失效")
        obj = Share(
            owner=user,
            bank=members[0] if single else uuid.uuid4(),
            code=available_code(12),
        )
    if not can_list(user):
        # Limit cumulative uploads as well as the request rate.
        require(
            Edition.objects.filter(
                share__owner=user, created__gte=timezone.now() - timedelta(days=1)
            ).count()
            < 30,
            "每日最多发布 30 个版本",
        )
    obj.members = members
    courses = list(dict.fromkeys(b["course"] for b in banks))
    title = "、".join(courses)
    obj.title = title if len(title) <= 200 else f"{courses[0]}等 {len(courses)} 门课程"
    if single:
        body = banks[0]
    else:
        body = {
            "banks": [
                dict(b, memberId=str(uuid.uuid5(obj.share_id, key)))
                for key, b in zip(members, banks)
            ]
        }
    obj.search_text = search_text(banks)
    obj.save()
    Edition.objects.create(share=obj, version=obj.version, content=body)
    return Response(summary(obj, owner=True))


@never_cache
@api_view(["GET", "POST"])
@permission_classes([AllowAny])
@throttle_classes([CodeThrottle])
def share(request):
    SessionAuthentication().enforce_csrf(request)
    visible = live().filter(private=False, owner__is_active=True)
    if request.method == "GET":
        q = request.query_params.get("search", "").strip()[:100]
        listing = visible.filter(listed=True, short_code__isnull=False).defer(
            "search_text"
        )
        if q:
            listing = listing.filter(
                Q(title__icontains=q) | Q(short_code__iexact=q) | match_metadata(q)
            )
        rank = Case(
            When(short_code__iexact=q, then=0),
            When(title__iexact=q, then=1),
            When(title__icontains=q, then=2),
            default=3,
        )
        return Response(
            [
                {**summary(x), "mine": x.owner_id == request.user.pk}
                for x in with_details(listing).order_by(rank, "-updated", "-pk")[:40]
            ]
        )
    d = request.data
    require(isinstance(d, dict))
    op = d.get("op")
    if op == "fetch":
        code = str(d.get("code", "")).strip().upper()
        obj = visible.filter(Q(code=code) | Q(listed=True, short_code=code)).first()
        if not obj:
            return Response({"error": "题库码无效、已过期或已撤销"}, status=404)
        return Response(
            {
                **summary(obj, code=code),
                "data": obj.editions.get(version=obj.version).content,
            }
        )
    if not request.user.is_authenticated:
        return Response(status=403)
    check_owner(request)
    owned = live().filter(owner=request.user)
    if op == "mine":
        return Response(
            [summary(o, owner=True) for o in with_details(owned).order_by("-updated")]
        )
    require(op in ("publish", "revoke", "rotate", "access"))
    if op == "publish":
        members, banks = publication(d)
    try:
        with transaction.atomic():
            User.objects.select_for_update().get(pk=request.user.pk)
            owned = owned.select_for_update()
            if op == "publish":
                return publish(request.user, d, owned, members, banks)
            if op == "revoke" and not d.get("shareId"):
                obj = owned.filter(code=str(d.get("code", ""))).first()
            else:
                obj = owned.filter(
                    share_id=s.UUIDField().run_validation(d.get("shareId"))
                ).first()
            require(obj, "无权操作")
            if d.get("shareId"):
                check_version(obj, d)
            if op == "revoke":
                obj.active = False
                obj.set_access("private")
            elif op == "rotate":
                require(not obj.private)
                obj.rotate()
            else:
                mode = d.get("mode")
                require(mode in ("private", "code", "public"))
                if mode == "public" and not can_list(request.user):
                    require(not obj.listed and not obj.review)
                    mode = "pending"
                obj.set_access(mode)
            obj.save()
            return Response(summary(obj, owner=True))
    except IntegrityError:
        return Response({"error": "保存冲突，请刷新重试"}, status=409)
