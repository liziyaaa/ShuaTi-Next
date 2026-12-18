import secrets
import uuid

from django.contrib.auth.models import User
from django.db import models


def new_invite():
    return secrets.token_urlsafe(15)


def new_code(length=12):
    # 60 bits, case insensitive and no visually ambiguous digits
    return "".join(
        secrets.choice("23456789ABCDEFGHJKLMNPQRSTUVWXYZ") for _ in range(length)
    )


class Invite(models.Model):
    code = models.CharField(max_length=64, unique=True, default=new_invite)
    remaining = models.PositiveSmallIntegerField(default=1)
    publisher = models.BooleanField(default=False)
    expires = models.DateTimeField(null=True, blank=True)


class Event(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    uid = models.UUIDField()
    payload = models.JSONField()
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "uid"], name="once_per_account")
        ]
        indexes = [models.Index(fields=["user", "id"])]


class Profile(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE)
    nickname = models.CharField(max_length=24)
    avatar = models.TextField(default="hello")


class RetiredCode(models.Model):
    # Do not reassign a revoked link to an unrelated resource.
    code = models.CharField(max_length=16, primary_key=True)


class Share(models.Model):
    share_id = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    search_text = models.TextField(blank=True, default="", editable=False)
    members = models.JSONField(default=list, blank=True)
    short_code = models.CharField(max_length=6, unique=True, null=True, editable=False)
    private = models.BooleanField("私有", default=False)
    review = models.CharField(
        "审核",
        max_length=10,
        choices=[("", "无申请"), ("pending", "待审核"), ("rejected", "未通过")],
        default="",
        blank=True,
    )
    owner = models.ForeignKey(User, on_delete=models.CASCADE)
    bank = models.UUIDField()
    code = models.CharField(max_length=16, default=new_code, unique=True)
    active = models.BooleanField(default=True)
    listed = models.BooleanField(default=False)
    expires = models.DateTimeField(blank=True, null=True)
    title = models.CharField(max_length=200)
    version = models.PositiveIntegerField(default=1)
    updated = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = verbose_name_plural = "题库分享"
        permissions = [("publish_bank", "发布共享题库")]

    @property
    def status(self):
        if self.private:
            return "private"
        if self.listed:
            return "public"
        return self.review or "code"

    def rotate(self):
        for code in (self.code, self.short_code):
            if code:
                RetiredCode.objects.get_or_create(code=code)
        self.code = available_code(12)
        self.short_code = available_code(6) if self.listed else None

    def set_access(self, status):
        self.listed = status == "public"
        self.private = status == "private"
        self.review = status if status in ("pending", "rejected") else ""
        if self.private:
            self.rotate()
        elif self.listed and not self.short_code:
            self.short_code = available_code(6)
        elif self.short_code and not self.listed:
            if RetiredCode.objects.filter(pk=self.code).exists():
                self.code = available_code(12)
            if status == "pending":
                return
            RetiredCode.objects.get_or_create(code=self.short_code)
            self.short_code = None


def available_code(length):
    while True:
        code = new_code(length)
        field = "code" if length == 12 else "short_code"
        if not (
            Share.objects.filter(**{field: code}).exists()
            or RetiredCode.objects.filter(pk=code).exists()
        ):
            return code


class Edition(models.Model):
    created = models.DateTimeField(auto_now_add=True)
    share = models.ForeignKey(Share, on_delete=models.CASCADE, related_name="editions")
    version = models.PositiveIntegerField()
    content = models.JSONField()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["share", "version"], name="one_edition")
        ]
